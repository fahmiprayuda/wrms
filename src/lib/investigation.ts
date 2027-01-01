import { z } from 'zod';
import { COMEBACK_SHIPMENT_TYPES } from '@/constants/rma';
import { arrivalsOnly, isReQcRound } from '@/lib/qc-form-name';
import { isSameCode } from '@/lib/shared-awb';

/**
 * Aturan murni (tanpa dependensi DB) untuk room "Investigasi":
 * barang yang dikembalikan Packer karena "actual fisik tidak diterima" (Issue #36),
 * paket yang tidak ditemukan QC sebelum dinilai (Issue #85), dan barang yang hilang selama QC ulang (Issue #113).
 */

export type InvestigationStatusValue = 'OPEN' | 'PENDING_BAC' | 'RESOLVED' | 'CLOSED_LOST';
export type InvestigationRootCauseValue = 'MISSED_HANDOVER' | 'QC_INPUT_ERROR' | 'NOT_FOUND';

/**
 * Asal kasus: ditolak Packer, paket yang tidak ditemukan QC, barang yang tidak ada di rak saat diambil SC
 * untuk QC ulang, atau barang QC ulang yang tidak sampai di QC.
 */
export type InvestigationSource = 'PACKER' | 'QC' | 'PICKING' | 'RE_QC';
export const INVESTIGATION_SOURCE_LABELS: Record<InvestigationSource, string> = {
    PACKER: 'Ditolak Packer',
    QC: 'Tidak ditemukan QC',
    PICKING: 'QC Ulang · tidak ada di rak',
    RE_QC: 'QC Ulang · tidak ditemukan QC',
};

/** Status yang menahan barang: tidak boleh diserahkan ke Packer selama salah satu ini aktif. */
export const ACTIVE_INVESTIGATION_STATUSES = ['OPEN', 'PENDING_BAC'] as const;

export function isActiveInvestigation(status: string): boolean {
    return (ACTIVE_INVESTIGATION_STATUSES as readonly string[]).includes(status);
}

// ---------------------------------------------------------------------------
// Aksi & transisi status
// ---------------------------------------------------------------------------

/**
 * Aksi QC pada sebuah investigasi:
 *  - FOUND_AT_QC  : kasus 1, fisik ketemu di meja QC (ketinggalan, tidak ikut diserahkan).
 *  - REQUEST_REQC : kasus 2, fisik ada tapi QC salah input Action -> buka untuk revisi (re-QC).
 *  - NOT_FOUND    : kasus 3, fisik tidak ditemukan -> data digantung sampai ada nomor BAC.
 *  - RECORD_BAC   : mencatat nomor BAC pada investigasi PENDING_BAC -> CLOSED_LOST.
 *  - COMPLETE_REQC: sistem, dipanggil otomatis saat re-QC selesai (kasus 2) -> RESOLVED.
 */
export type InvestigationAction =
    | 'FOUND_AT_QC'
    | 'REQUEST_REQC'
    | 'NOT_FOUND'
    | 'RECORD_BAC'
    | 'COMPLETE_REQC';

export interface InvestigationState {
    status: InvestigationStatusValue;
    rootCause: InvestigationRootCauseValue | null;
}

export function resolveInvestigationTransition(
    current: InvestigationState,
    action: InvestigationAction,
    source: InvestigationSource = 'PACKER'
): InvestigationState {
    const { status, rootCause } = current;

    if (status === 'RESOLVED' || status === 'CLOSED_LOST') {
        throw new Error(
            `Investigasi sudah ditutup (${status}) dan tidak bisa diubah lagi.`
        );
    }

    switch (action) {
        case 'FOUND_AT_QC':
            return { status: 'RESOLVED', rootCause: source === 'PACKER' ? 'MISSED_HANDOVER' : null };

        case 'REQUEST_REQC':
            if (source !== 'PACKER') throw new Error('Barang ini tidak ditemukan sebelum dinilai, jadi tidak ada hasil QC yang bisa direvisi.');
            return { status: 'OPEN', rootCause: 'QC_INPUT_ERROR' };

        case 'NOT_FOUND':
            if (status !== 'OPEN') {
                throw new Error('Hanya investigasi berstatus OPEN yang bisa ditandai "fisik tidak ditemukan".');
            }
            return { status: 'PENDING_BAC', rootCause: 'NOT_FOUND' };

        case 'RECORD_BAC':
            if (status !== 'PENDING_BAC') {
                throw new Error('Nomor BAC hanya bisa dicatat untuk investigasi berstatus PENDING_BAC.');
            }
            return { status: 'CLOSED_LOST', rootCause: 'NOT_FOUND' };

        case 'COMPLETE_REQC':
            if (status !== 'OPEN' || rootCause !== 'QC_INPUT_ERROR') {
                throw new Error('Revisi QC hanya bisa menutup investigasi yang sudah dibuka untuk revisi.');
            }
            return { status: 'RESOLVED', rootCause: 'QC_INPUT_ERROR' };

        default: {
            const exhaustive: never = action;
            throw new Error(`Aksi investigasi tidak dikenal: ${String(exhaustive)}`);
        }
    }
}

/** Barang boleh di-QC ulang hanya bila investigasi dibuka untuk revisi (kasus 2). */
export function allowsReQc(inv: InvestigationState): boolean {
    return inv.status === 'OPEN' && inv.rootCause === 'QC_INPUT_ERROR';
}

/**
 * Siapa yang harus bergerak di sebuah kasus, atau null bila sudah selesai (Issue #117). Kasus yang dibuka untuk
 * revisi dikerjakan di Pending QC Queue, bukan dicari lagi.
 */
export function investigationDesk(
    inv: InvestigationState & { source?: InvestigationSource }
): 'LEAD' | 'QC_QUEUE' | 'SC' | 'QC' | null {
    if (inv.status === 'PENDING_BAC') return 'LEAD';
    if (inv.status !== 'OPEN') return null;
    if (allowsReQc(inv)) return 'QC_QUEUE';
    return inv.source === 'PICKING' ? 'SC' : 'QC';
}

// ---------------------------------------------------------------------------
// Hak akses
// ---------------------------------------------------------------------------

export const INVESTIGATION_RESOLVER_ROLES = ['QC_INSPECTOR', 'WAREHOUSE_LEAD', 'SUPER_ADMIN'] as const;
export const BAC_RECORDER_ROLES = ['WAREHOUSE_LEAD', 'SUPER_ADMIN'] as const;
/** Barang yang tidak ada di rak dicari petugas gudang, bukan QC. */
const PICKING_RESOLVER_ROLES = ['OPERATOR', 'WAREHOUSE_LEAD', 'SUPER_ADMIN'] as const;

export function canPerformInvestigationAction(
    role: string | null | undefined,
    action: Exclude<InvestigationAction, 'COMPLETE_REQC'>,
    source: InvestigationSource = 'PACKER'
): boolean {
    if (!role) return false;
    const resolvers = source === 'PICKING' ? PICKING_RESOLVER_ROLES : INVESTIGATION_RESOLVER_ROLES;
    const allowed: readonly string[] = action === 'RECORD_BAC' ? BAC_RECORDER_ROLES : resolvers;
    return allowed.includes(role);
}

// ---------------------------------------------------------------------------
// Validasi input
// ---------------------------------------------------------------------------

export const investigationActionSchema = z
    .object({
        investigationId: z.string().min(1, 'investigationId wajib diisi.'),
        action: z.enum(['FOUND_AT_QC', 'REQUEST_REQC', 'NOT_FOUND', 'RECORD_BAC']),
        notes: z.string().trim().max(500, 'Catatan maksimal 500 karakter.').optional(),
        bacNumber: z.string().trim().max(60, 'Nomor BAC maksimal 60 karakter.').optional(),
        /** Bukti scan saat barang atau paket yang dicari ketemu. */
        scannedCode: z.string().trim().max(100).optional(),
    })
    .superRefine((v, ctx) => {
        if (v.action === 'NOT_FOUND' && (v.notes?.length ?? 0) < 5) {
            ctx.addIssue({
                code: 'custom',
                path: ['notes'],
                message: 'Catatan pencarian wajib diisi (minimal 5 karakter) saat menandai fisik tidak ditemukan.',
            });
        }
        if (v.action === 'RECORD_BAC' && (v.bacNumber?.length ?? 0) < 3) {
            ctx.addIssue({
                code: 'custom',
                path: ['bacNumber'],
                message: 'Nomor BAC wajib diisi (minimal 3 karakter).',
            });
        }
    });

export type InvestigationActionInput = z.infer<typeof investigationActionSchema>;

const MIN_NOTES = 5;

const hasCode = (target: { rmaNumber: string; awbs: string[] }, code: string) =>
    [target.rmaNumber, ...target.awbs].some((c) => isSameCode(c, code));

/** Alasan "ketemu" belum bisa diterima: paket wajib di-scan, atau diberi alasan bila barcode-nya rusak. */
export function foundEvidenceProblem(
    input: { scannedCode?: string; notes?: string },
    target: { rmaNumber: string; awbs: string[] }
): string | null {
    if (!input.scannedCode) {
        return (input.notes?.length ?? 0) >= MIN_NOTES
            ? null
            : `Scan paketnya, atau isi alasan (minimal ${MIN_NOTES} karakter) kalau barcode-nya rusak.`;
    }
    return hasCode(target, input.scannedCode) ? null : `Kode scan "${input.scannedCode}" tidak cocok dengan paket ${target.rmaNumber}.`;
}

// ---------------------------------------------------------------------------
// Paket yang tidak ditemukan QC (Issue #85)
// ---------------------------------------------------------------------------

export const reportMissingSchema = z.object({
    returnOrderId: z.string().min(1, 'RMA wajib dipilih.'),
    /** Kosong hanya untuk data lama tanpa baris kedatangan. */
    shipmentId: z.string().min(1).nullish(),
    notes: z
        .string()
        .trim()
        .min(MIN_NOTES, `Catatan wajib diisi (minimal ${MIN_NOTES} karakter).`)
        .max(500, 'Catatan maksimal 500 karakter.'),
});

type CaseRef = { status: string };
const BLOCKING: readonly string[] = [...ACTIVE_INVESTIGATION_STATUSES, 'CLOSED_LOST'];
const blockingCases = (cases: CaseRef[] | undefined) => (cases ?? []).filter((c) => BLOCKING.includes(c.status));

/** Paket sedang diinvestigasi atau sudah dinyatakan hilang. */
export const isPackageMissing = (shipment: { investigations?: CaseRef[] }) => blockingCases(shipment.investigations).length > 0;

/** Alasan paket ini tidak bisa dinilai, atau null. */
export function missingPackageLock(cases: CaseRef[] | undefined): string | null {
    const blocking = blockingCases(cases);
    if (blocking.length === 0) return null;
    return blocking.some((c) => c.status === 'CLOSED_LOST')
        ? 'Paket ini sudah dinyatakan hilang (BAC).'
        : 'Paket ini sedang diinvestigasi karena tidak ditemukan. Scan paketnya di halaman QC kalau sudah ketemu.';
}

/** Kedatangan ini sudah dinilai. Hasil QC lama tanpa ID kedatangan milik kedatangan pertama. */
export function isArrivalInspected(
    records: { shipmentId?: string | null }[],
    shipment: { id: string; shipmentSeq: number; shipmentType: string } | null
) {
    if (!shipment) return records.length > 0;
    const isFirst = shipment.shipmentSeq === 1 && !isReQcRound(shipment);
    return records.some((r) => r.shipmentId === shipment.id || (!r.shipmentId && isFirst));
}

/** Alasan paket tidak bisa dilaporkan tidak ditemukan, atau null bila bisa. */
export function missingReportBlock(p: {
    rmaNumber: string;
    qcReceivedAt: Date | string | null | undefined;
    /** Manifest Inbound → QC paket ini; null untuk data lama. */
    manifest: { manifestNumber: string; completedAt: Date | string | null } | null | undefined;
    inspected: boolean;
    investigations?: CaseRef[];
    /** Barang QC ulang bisa dilaporkan sebelum di-scan, karena surat jalannya tidak perlu ditutup (Issue #113). */
    reQc?: boolean;
}): string | null {
    const locked = missingPackageLock(p.investigations);
    if (locked) return `${p.rmaNumber}: ${locked}`;
    if (!p.reQc && !p.qcReceivedAt) return `Paket ${p.rmaNumber} belum di-scan terima QC.`;
    if (p.manifest && !p.manifest.completedAt) {
        return `Serah terima ${p.manifest.manifestNumber} belum ditutup. Tekan Selesai Terima dulu, baru paketnya bisa dilaporkan.`;
    }
    if (p.inspected) return `Paket ${p.rmaNumber} sudah dinilai QC.`;
    return null;
}

interface CarrierShipment {
    id: string;
    shipmentType: string;
    investigations?: CaseRef[];
}

/** Kedatangan yang membawa barang ini. Paket susulan membawa barangnya sendiri, jadi tidak ikut dihitung (Issue #139). */
function carriersOf(item: { arrivalId: string | null; previousItemId: string | null } | null, shipments: CarrierShipment[]) {
    const isComeback = (s: CarrierShipment) => COMEBACK_SHIPMENT_TYPES.includes(s.shipmentType);
    // RMA tanpa data barang: paket mana pun yang datang cukup untuk melengkapinya.
    if (!item) return shipments.filter((s) => !isComeback(s));
    if (item.arrivalId) return shipments.filter((s) => s.id === item.arrivalId);
    // Data lama: barang pengganti dibawa kedatangan ulang terakhir.
    if (item.previousItemId) return shipments.filter(isComeback).slice(-1);
    return shipments.filter((s) => !isComeback(s) && s.shipmentType !== 'SUPPLEMENTARY');
}

/** Status barang yang belum dinilai menurut kasus paket yang membawanya. Barang baru tertahan bila semua paketnya hilang atau dicari. */
export function packageCaseStatus(
    item: { arrivalId: string | null; previousItemId: string | null; currentGrade: string | null } | null,
    allShipments: CarrierShipment[]
): 'OPEN' | 'CLOSED_LOST' | null {
    if (item?.currentGrade) return null;
    const carriers = carriersOf(item, arrivalsOnly(allShipments));
    if (carriers.length === 0 || !carriers.every(isPackageMissing)) return null;
    return carriers.every((s) => s.investigations?.some((c) => c.status === 'CLOSED_LOST')) ? 'CLOSED_LOST' : 'OPEN';
}

export interface MissingPackage {
    investigationId: string;
    rmaNumber: string;
    awbs: string[];
}

/** Cocokkan hasil scan dengan paket yang sedang dicari. `others` adalah paket lain yang masih ada di QC. */
export function matchMissingScan(
    missing: MissingPackage[],
    others: { rmaNumber: string; trackingNumber: string }[],
    code: string
): { found: MissingPackage } | { problem: string } | null {
    const hits = missing.filter((m) => hasCode(m, code));
    if (hits.length === 0) return null;
    const byRma = hits.some((m) => isSameCode(m.rmaNumber, code));
    if (byRma && (hits.length > 1 || others.some((o) => isSameCode(o.rmaNumber, code)))) {
        return { problem: `${hits[0].rmaNumber} punya lebih dari satu paket di QC. Scan AWB paketnya.` };
    }
    const sharesAwb = new Set([...hits, ...others.filter((o) => isSameCode(o.trackingNumber, code))].map((p) => p.rmaNumber));
    if (!byRma && sharesAwb.size > 1) return { problem: `AWB ${code} dipakai beberapa RMA. Scan Kode RMA paketnya.` };
    if (hits.length > 1) return { problem: `Ada beberapa kasus untuk AWB ${code}. Selesaikan di tab Investigasi, QC Handover.` };
    return { found: hits[0] };
}

// ---------------------------------------------------------------------------
// Jejak serah terima & penanggung jawab
// ---------------------------------------------------------------------------

export type CustodyStage =
    | 'SC_PICKING'
    | 'SC_PUTAWAY'
    | 'PACKER_RECEIPT'
    | 'QC_RECEIPT'
    | 'INBOUND_HANDOVER'
    | 'INBOUND_REGISTERED';

export interface CustodyEvent {
    action: string;
    performedAt: Date | string;
    performedById: string;
    performedByName?: string | null;
    /** Hanya untuk penerimaan QC dan pengambilan barang QC ulang: metode yang dicatat saat itu. */
    receiveMethod?: 'SCAN' | 'MANUAL' | null;
    /** Manifest Inbound → QC yang diterima (QC_MANIFEST_RECEIVED) atau ditutup (QC_HANDOVER_COMPLETED). */
    qcManifestId?: string | null;
}

export interface ResponsibleParty {
    userId: string | null;
    userName: string | null;
    stage: CustodyStage | null;
    receivedAt: Date | string | null;
    /** True bila penerimaan terakhir TIDAK didukung bukti scan (MANUAL atau tanpa catatan metode). */
    lacksScanEvidence: boolean;
    /** True bila rantai tidak lengkap sampai ke penerimaan fisik QC. */
    incompleteChain: boolean;
}

/** Event yang berarti "seseorang mengonfirmasi memegang fisik barang". */
const PHYSICAL_RECEIPT_ACTIONS: Record<string, CustodyStage> = {
    DISPOSITION_EXECUTED: 'SC_PUTAWAY',
    BIN_MOVED: 'SC_PUTAWAY',
    RE_QC_SENT_TO_QC: 'SC_PICKING',
    QC_MANIFEST_RECEIVED: 'QC_RECEIPT',
    PACKER_RECEIPT_CONFIRMED: 'PACKER_RECEIPT',
};

function toTime(value: Date | string): number {
    return new Date(value).getTime();
}

/** Event yang mencatat apakah barangnya di-scan. */
export const SCANNED_RECEIPT_ACTIONS: readonly string[] = ['QC_MANIFEST_RECEIVED', 'RE_QC_SENT_TO_QC'];

/**
 * Penanggung jawab = penerima terakhir yang mengonfirmasi menerima fisik barang.
 * Untuk penerimaan QC, itu petugas yang menutup serah terima (Issue #83), bukan yang men-scan;
 * manifest lama tanpa catatan penutup memakai petugas yang men-scan.
 * Fallback bila belum ada konfirmasi fisik: serah terima Inbound, lalu pendaftaran Inbound
 * (rantai ditandai tidak lengkap).
 */
export function deriveResponsibleParty(events: CustodyEvent[]): ResponsibleParty {
    const sorted = [...events].sort((a, b) => toTime(a.performedAt) - toTime(b.performedAt));

    const lastReceipt = [...sorted].reverse().find((e) => e.action in PHYSICAL_RECEIPT_ACTIONS);
    if (lastReceipt) {
        const stage = PHYSICAL_RECEIPT_ACTIONS[lastReceipt.action];
        const closing =
            lastReceipt.action === 'QC_MANIFEST_RECEIVED' && lastReceipt.qcManifestId
                ? sorted.find((e) => e.action === 'QC_HANDOVER_COMPLETED' && e.qcManifestId === lastReceipt.qcManifestId)
                : undefined;
        const holder = closing ?? lastReceipt;
        return {
            userId: holder.performedById,
            userName: holder.performedByName ?? null,
            stage,
            receivedAt: holder.performedAt,
            lacksScanEvidence: SCANNED_RECEIPT_ACTIONS.includes(lastReceipt.action) && lastReceipt.receiveMethod !== 'SCAN',
            incompleteChain: false,
        };
    }

    const fallbacks: Array<[string, CustodyStage]> = [
        ['HANDOVER_TO_QC', 'INBOUND_HANDOVER'],
        ['INBOUND_REGISTERED', 'INBOUND_REGISTERED'],
    ];
    for (const [action, stage] of fallbacks) {
        const ev = [...sorted].reverse().find((e) => e.action === action);
        if (ev) {
            return {
                userId: ev.performedById,
                userName: ev.performedByName ?? null,
                stage,
                receivedAt: ev.performedAt,
                lacksScanEvidence: true,
                incompleteChain: true,
            };
        }
    }

    return {
        userId: null,
        userName: null,
        stage: null,
        receivedAt: null,
        lacksScanEvidence: true,
        incompleteChain: true,
    };
}

/** Label tampilan untuk event di timeline investigasi. */
export const CUSTODY_EVENT_LABELS: Record<string, string> = {
    INBOUND_REGISTERED: 'Barang diterima & didaftarkan di Inbound',
    HANDOVER_TO_QC: 'Diserahkan Inbound ke QC',
    QC_MANIFEST_RECEIVED: 'Diterima fisik oleh QC',
    QC_HANDOVER_COMPLETED: 'Serah terima ditutup (Selesai Terima)',
    HANDOVER_TO_PACKER: 'Diserahkan QC ke Packer (manifest dibuat)',
    PACKER_RECEIPT_CONFIRMED: 'Diterima fisik oleh Packer',
    PACKER_RETURNED_TO_QC: 'Packer: fisik tidak diterima, dikembalikan ke QC',
    DISPOSITION_EXECUTED: 'Disimpan di rak oleh Stock Control',
    BIN_MOVED: 'Dipindah ke bin lain',
    RE_QC_SENT_TO_QC: 'Diambil dari rak dan diserahkan ke QC (QC Ulang)',
    INVESTIGATION_OPENED: 'Investigasi dibuka',
    INVESTIGATION_RESOLVED: 'Investigasi diselesaikan',
    INVESTIGATION_REQC_REQUESTED: 'Dibuka untuk revisi data QC (re-QC)',
    INVESTIGATION_NOT_FOUND: 'Ditandai: fisik tidak ditemukan',
    INVESTIGATION_BAC_RECORDED: 'Nomor BAC dicatat, investigasi ditutup (hilang)',
};

export const CUSTODY_AUDIT_ACTIONS = Object.keys(CUSTODY_EVENT_LABELS);

export const STAGE_LABELS: Record<CustodyStage, string> = {
    SC_PICKING: 'Pengambilan dari rak untuk QC Ulang',
    SC_PUTAWAY: 'Penyimpanan di rak',
    PACKER_RECEIPT: 'Penerimaan Packer',
    QC_RECEIPT: 'Penerimaan QC dari Inbound',
    INBOUND_HANDOVER: 'Serah terima Inbound → QC',
    INBOUND_REGISTERED: 'Pendaftaran di Inbound',
};

/** Keterangan satu event dari isi audit log-nya. */
export function custodyDetail(action: string, newState: unknown): string | null {
    if (!newState || typeof newState !== 'object' || Array.isArray(newState)) return null;
    const s = newState as Record<string, unknown>;
    const parts: string[] = [];
    if (typeof s.manifestNumber === 'string') parts.push(`Manifest ${s.manifestNumber}`);
    if (typeof s.qcManifestNumber === 'string') parts.push(`Manifest ${s.qcManifestNumber}`);
    if (typeof s.scannedCode === 'string') parts.push(`Scan: ${s.scannedCode}`);
    if (typeof s.binCode === 'string') parts.push(`Bin ${s.binCode}`);
    if (s.receiveMethod === 'MANUAL' && typeof s.manualReason === 'string') {
        parts.push(`Manual: ${s.manualReason}`);
    }
    // Alasan di Selesai Terima adalah alasan paket lain yang ditolak.
    if (action !== 'QC_HANDOVER_COMPLETED' && typeof s.reason === 'string') parts.push(s.reason);
    if (typeof s.bacNumber === 'string') parts.push(`BAC ${s.bacNumber}`);
    return parts.length > 0 ? parts.join(' · ') : null;
}
