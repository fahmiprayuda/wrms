/** Aturan putaway barang yang sudah diterima Stock Control (Issue #67, #101). Murni, aman di client. */
import { z } from 'zod';
import type { PositionStage } from '@/lib/item-position';
import { withBoxmates, type ScBox } from '@/lib/sc-box';
import { sameStorageClaim, sameStorageProblem, type StorageClaim } from '@/lib/same-storage';
import { isSameCode, rmasOfAwb, sharedAwbMessage, type AwbPackage } from '@/lib/shared-awb';
import { BIN_TYPE_LABELS, isTransitBin } from '@/lib/storage';
import type { RmaStatus } from '@/types/domain';

export const MAX_PUTAWAY_ITEMS = 200;

export const putawaySchema = z.object({
    items: z
        .array(
            z.object({
                returnItemId: z.string().min(1, 'ID barang wajib diisi.'),
                destinationBinId: z.string().min(1, 'Bin tujuan wajib dipilih.'),
            })
        )
        .min(1, 'Pilih minimal satu barang.')
        .max(MAX_PUTAWAY_ITEMS, `Maksimal ${MAX_PUTAWAY_ITEMS} barang sekali simpan.`)
        .refine((l) => new Set(l.map((i) => i.returnItemId)).size === l.length, 'Ada barang yang terpilih dua kali.'),
});

export interface PutawayState {
    packingStatus: string;
    outboundReleasedAt: Date | null;
    currentBin: { binType: string } | null;
    dispositionActions: { executedAt: Date }[];
    /** Hasil QC terbaru beserta kedatangan yang diperiksa. */
    inspectionRecords: { shipment: { warehouseReceivedAt: Date | null } | null }[];
    returnOrder: { warehouseReceivedAt: Date | null };
    /** Sedang di QC untuk QC ulang, jadi penerimaan SC yang lama tidak berlaku lagi. */
    atReQc: boolean;
    /** Sedang diinvestigasi atau dinyatakan hilang. */
    blocked: boolean;
}

/** Kapan SC menerima barang ini, menurut kedatangan yang terakhir dinilai QC. */
export function scReceivedAt(item: Pick<PutawayState, 'inspectionRecords' | 'returnOrder'>): Date | null {
    const shipment = item.inspectionRecords[0]?.shipment;
    return shipment ? shipment.warehouseReceivedAt : item.returnOrder.warehouseReceivedAt;
}

/** Sudah diterima SC, tetapi belum ditaruh di rak. */
export function isWaitingPutaway(item: PutawayState): boolean {
    if (item.packingStatus !== 'NOT_APPLICABLE' || item.outboundReleasedAt || item.atReQc || item.blocked) return false;

    const receivedAt = scReceivedAt(item);
    if (!receivedAt) return false;

    const onRack = item.currentBin !== null && item.currentBin.binType !== 'INBOUND_STAGING';
    // Barang di rak bisa kembali ke QC lewat kedatangan susulan, lalu diterima SC lagi.
    const lastAction = item.dispositionActions[0];
    return !onRack || (lastAction !== undefined && receivedAt > lastAction.executedAt);
}

/** Status RMA yang barangnya bisa disimpan. */
export const PUTAWAY_STATUSES: RmaStatus[] = ['GRADED', 'DISPOSITION_PENDING'];

/** Alasan barang yang sudah diterima SC tetap tidak bisa disimpan, atau null bila akan masuk antrean. */
export function putawayBlock(item: { graded: boolean; rmaStatus: RmaStatus }): string | null {
    if (!item.graded) return 'belum dinilai QC.';
    if (PUTAWAY_STATUSES.includes(item.rmaStatus)) return null;
    return `berstatus ${item.rmaStatus}, jadi tidak bisa disimpan. Minta tim RL membuat tiket QC Ulang.`;
}

/** Alasan bin tidak bisa menjadi tujuan putaway, atau null. */
export const binProblem = (bin: { code: string; binType: string }): string | null =>
    isTransitBin(bin.binType) ? `${bin.code} adalah area ${BIN_TYPE_LABELS[bin.binType]}, bukan rak penyimpanan.` : null;

export interface PutawayBin {
    id: string;
    code: string;
    label: string;
    binType: string;
}

interface ScannableItem {
    id: string;
    rmaNumber: string;
    awbs: string[];
    graded: boolean;
    storage: string | null;
    binType: string | null;
    box: ScBox | null;
    /** Keterangan untuk barang dari paket susulan (Issue #139). */
    origin: string | null;
    arrivalId: string | null;
    /** Storage yang dipakai barang-barang RMA ini, termasuk barangnya sendiri. */
    claims: StorageClaim[];
}

export interface PutawayRow {
    itemId: string;
    /** Disimpan juga supaya barang yang sudah hilang dari antrean tetap bisa disebutkan. */
    rmaNumber: string;
    binId: string | null;
}

/** Hasil scan yang belum disimpan. */
export interface PutawayDraft {
    rows: PutawayRow[];
    /** RMA berikutnya langsung masuk ke bin ini. */
    activeBinId: string | null;
}

export const EMPTY_PUTAWAY: PutawayDraft = { rows: [], activeBinId: null };

export interface ScanOutcome {
    draft: PutawayDraft;
    tone: 'ok' | 'warn' | 'error';
    text: string;
}

export const findBin = <B extends PutawayBin>(bins: B[], code: string) => bins.find((b) => isSameCode(b.code, code));

/** Bentuk kode bin: `NOM-01-01-01` atau `BIN-IB-001`. No RMA hanya punya dua kelompok angka. */
const looksLikeBin = (code: string) => /^([A-Z]{2,4}(-\d{1,3}){3}|BIN-[A-Z]{2}-\d+)$/i.test(code);

/** Bin berbeda tipe dengan storage dari QC. Hanya peringatan, karena storage bebas diatur di lapangan. */
export const isOtherStorage = (item: { binType: string | null }, bin: { binType: string }) =>
    item.binType !== null && item.binType !== bin.binType;

const rmaList = (items: { rmaNumber: string }[]) => [...new Set(items.map((i) => i.rmaNumber))].join(', ');

/**
 * Alasan bin ini tidak bisa dipakai karena barang lain dari RMA yang sama sudah di storage itu, atau null (Issue #139).
 * Yang sudah punya bin di daftar dihitung di bin itu, bukan di storage dari QC.
 */
export function binConflict(
    draft: PutawayDraft,
    item: ScannableItem,
    bin: PutawayBin,
    { items, bins }: { items: ScannableItem[]; bins: PutawayBin[] }
): string | null {
    const planned = draft.rows.flatMap((row): StorageClaim[] => {
        const target = bins.find((b) => b.id === row.binId);
        const mate = items.find((i) => i.id === row.itemId);
        if (!target || mate?.rmaNumber !== item.rmaNumber) return [];
        return [{ itemId: mate.id, arrivalId: mate.arrivalId, binType: target.binType, binCode: null, position: 'daftar putaway ini', ticketNumber: null }];
    });
    const moved = new Set(planned.map((c) => c.itemId));
    const claims = [...planned, ...item.claims.filter((c) => !moved.has(c.itemId))];
    const claim = sameStorageClaim(claims, bin.binType, { itemIds: [item.id], arrivalId: item.arrivalId });
    return claim && sameStorageProblem(item.rmaNumber, claim);
}

const firstConflict = (draft: PutawayDraft, targets: ScannableItem[], bin: PutawayBin, context: { items: ScannableItem[]; bins: PutawayBin[] }) =>
    targets.reduce<string | null>((found, item) => found ?? binConflict(draft, item, bin, context), null);

function placed(draft: PutawayDraft, items: ScannableItem[], bin: PutawayBin, text: string): ScanOutcome {
    const others = items.filter((i) => isOtherStorage(i, bin));
    if (others.length === 0) return { draft, tone: 'ok', text };
    return {
        draft,
        tone: 'warn',
        text: `${text} Storage dari QC berbeda dengan rak ${BIN_TYPE_LABELS[bin.binType] ?? bin.binType}: ${rmaList(others)}. Tetap bisa disimpan.`,
    };
}

/** Masukkan barang ke daftar, sama untuk scan maupun centang. Barang ikut bin aktif bila ada. */
export function addItems(draft: PutawayDraft, items: ScannableItem[], context: { items: ScannableItem[]; bins: PutawayBin[] }): ScanOutcome {
    const { bins } = context;
    const listed = new Map(draft.rows.map((r) => [r.itemId, r]));
    const codes = rmaList(items);
    const fresh = items.filter((i) => i.graded && !listed.has(i.id));
    if (fresh.length === 0) {
        const row = items.map((i) => listed.get(i.id)).find((r) => r !== undefined);
        if (!row) return { draft, tone: 'error', text: `${codes} belum dinilai QC.` };
        const bin = bins.find((b) => b.id === row.binId);
        return { draft, tone: 'warn', text: `${codes} sudah ada di daftar, ${bin ? `bin ${bin.code}` : 'belum punya bin'}.` };
    }
    if (draft.rows.length + fresh.length > MAX_PUTAWAY_ITEMS) {
        return { draft, tone: 'error', text: `${codes} belum masuk. Maksimal ${MAX_PUTAWAY_ITEMS} barang sekali simpan, simpan dulu daftarnya.` };
    }
    const active = bins.find((b) => b.id === draft.activeBinId);
    const conflict = active && firstConflict(draft, fresh, active, context);
    if (conflict) return { draft, tone: 'error', text: conflict };
    const rows = fresh.map((i) => ({ itemId: i.id, rmaNumber: i.rmaNumber, binId: active?.id ?? null }));
    const next = { ...draft, rows: [...draft.rows, ...rows] };
    return active
        ? placed(next, fresh, active, `${codes} masuk ke ${active.code}.`)
        : { draft: next, tone: 'ok', text: `${codes} masuk daftar, menunggu bin.` };
}

function scanBin(draft: PutawayDraft, bin: PutawayBin, context: { items: ScannableItem[]; bins: PutawayBin[] }): ScanOutcome {
    const { items } = context;
    const problem = binProblem(bin);
    if (problem) return { draft, tone: 'error', text: problem };

    const waiting = new Set(draft.rows.filter((r) => !r.binId).map((r) => r.itemId));
    if (waiting.size === 0) {
        return { draft: { ...draft, activeBinId: bin.id }, tone: 'ok', text: `Bin aktif: ${bin.code}. Scan RMA yang ditaruh di sini.` };
    }
    const filled = { ...draft, rows: draft.rows.map((r) => (r.binId ? r : { ...r, binId: bin.id })) };
    const conflict = firstConflict(filled, items.filter((i) => waiting.has(i.id)), bin, context);
    if (conflict) return { draft, tone: 'error', text: conflict };
    // Bin yang mengisi barang menunggu tidak menjadi aktif, supaya RMA berikutnya tidak ikut masuk diam-diam.
    return placed({ ...filled, activeBinId: null }, items.filter((i) => waiting.has(i.id)), bin, `${waiting.size} barang masuk ke ${bin.code}.`);
}

/** "RMA1 punya 2 barang di antrean: Keep Log (Main), Keep WH (Follow-up #2 · Kelengkapan)". */
const severalText = (items: ScannableItem[]) =>
    `${items[0].rmaNumber} punya ${new Set(items.map((i) => i.arrivalId)).size} barang di antrean: ` +
    items.map((i) => `${i.storage ?? 'Tanpa storage'} (${i.origin ?? 'Main'})`).join(', ');

/**
 * Barang yang dimaksud scan RMA. Dua barang dari RMA yang sama kodenya sama, jadi yang dipilih adalah yang storage-nya
 * cocok dengan bin aktif (Issue #139).
 */
function pickScanned(found: ScannableItem[], active: PutawayBin | undefined): { items: ScannableItem[] } | { problem: string } {
    if (new Set(found.map((i) => i.arrivalId)).size < 2) return { items: found };
    if (!active) return { problem: `${severalText(found)}. Scan raknya dulu, atau centang barangnya di daftar.` };
    const matches = found.filter((i) => i.binType === active.binType);
    if (new Set(matches.map((i) => i.arrivalId)).size === 1) return { items: matches };
    const storage = BIN_TYPE_LABELS[active.binType] ?? active.binType;
    return { problem: `${severalText(found)}. Bin aktif ${active.code} (${storage}) tidak menunjuk satu barang. Centang barangnya di daftar.` };
}

/** Hasil satu scan, atau null bila kodenya tidak ada di antrean dan alasannya perlu ditanyakan ke server. */
export function applyScan(
    draft: PutawayDraft,
    code: string,
    { items, bins, awbPackages }: { items: ScannableItem[]; bins: PutawayBin[]; awbPackages: AwbPackage[] }
): ScanOutcome | null {
    const bin = findBin(bins, code);
    if (bin) return scanBin(draft, bin, { items, bins });
    if (looksLikeBin(code)) {
        return { draft, tone: 'error', text: `Bin ${code} belum terdaftar. Daftarkan dulu di Storage Config.` };
    }

    // Semua RMA di AWB ikut dihitung, termasuk yang tidak menunggu putaway: paket yang dipegang bisa salah satunya.
    const awbRmas = rmasOfAwb(awbPackages, code);
    if (awbRmas.length > 1) return { draft, tone: 'error', text: sharedAwbMessage(code, awbRmas) };

    const byRma = items.filter((i) => isSameCode(i.rmaNumber, code));
    const found = byRma.length > 0 ? byRma : items.filter((i) => i.awbs.some((awb) => isSameCode(awb, code)));
    if (found.length === 0) return null;
    const picked = pickScanned(found, bins.find((b) => b.id === draft.activeBinId));
    if ('problem' in picked) return { draft, tone: 'error', text: picked.problem };
    return addItems(draft, withBoxmates(picked.items, items), { items, bins });
}

/** Baca draft dari browser. Bentuk yang tidak dikenal dibuang. */
export function parsePutawayDraft(saved: unknown): PutawayDraft | null {
    const result = z
        .object({
            rows: z.array(z.object({ itemId: z.string(), rmaNumber: z.string(), binId: z.string().nullable() })),
            activeBinId: z.string().nullable(),
        })
        .safeParse(saved);
    return result.success ? result.data : null;
}

/** Alasan sebuah barang tidak bisa di-putaway sekarang. */
export function notWaitingReason(item: { stage: PositionStage; label: string; released: boolean; held: boolean }): string {
    if (item.released) return 'sudah keluar gudang.';
    switch (item.stage) {
        case 'STORED':
            return `sudah tersimpan di ${item.label}.`;
        case 'WAITING_SC':
            return item.held
                ? 'sedang ditahan karena selisih. Selesaikan di QC Handover, tab Selisih.'
                : 'belum diterima Stock Control. Selesaikan Checklist SC dulu.';
        case 'INVESTIGATION':
            return 'sedang diinvestigasi.';
        case 'LOST':
            return 'sudah dinyatakan hilang.';
        case 'PACKER':
        case 'OUTBOUND':
            return `sedang diproses untuk dikirim (${item.label}).`;
        default:
            return `belum diterima Stock Control (posisi: ${item.label}).`;
    }
}
