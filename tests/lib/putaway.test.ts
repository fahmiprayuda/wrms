import { describe, it, expect } from 'vitest';
import {
    addItems,
    applyScan,
    binProblem,
    EMPTY_PUTAWAY,
    isWaitingPutaway,
    MAX_PUTAWAY_ITEMS,
    notWaitingReason,
    parsePutawayDraft,
    putawayBlock,
    putawaySchema,
    scReceivedAt,
    type PutawayDraft,
    type PutawayState,
} from '@/lib/putaway';
import type { StorageClaim } from '@/lib/same-storage';

const at = (h: number) => new Date(Date.UTC(2026, 11, 24, h));

const bin = (code: string, binType: string) => ({ id: code, code, label: code, binType });
const bins = [
    bin('NOM-01-01-01', 'NOT_MATCH'),
    bin('LOG-01-01-01', 'KEEP_LOG'),
    bin('BIN-IB-001', 'INBOUND_STAGING'),
    bin('BIN-QC-001', 'QC_AREA'),
    bin('BIN-OS-001', 'OUTBOUND_STAGING'),
];
const item = (n: number, over = {}) => ({
    id: `i${n}`,
    rmaNumber: `RMA${n}`,
    awbs: [`AWB${n}`],
    graded: true,
    storage: 'Notmatch',
    binType: 'NOT_MATCH',
    box: null,
    origin: null as string | null,
    arrivalId: null as string | null,
    claims: [] as StorageClaim[],
    ...over,
});
const context: Parameters<typeof applyScan>[2] = { items: [1, 2, 3].map((n) => item(n)), bins, awbPackages: [] };

/** Scan beruntun. Return draft akhir, tujuan tiap barang, dan tanggapan terakhir. */
function scan(codes: string[], ctx: Parameters<typeof applyScan>[2] = context, start: PutawayDraft = EMPTY_PUTAWAY) {
    let draft = start;
    let last: ReturnType<typeof applyScan> = null;
    for (const code of codes) {
        last = applyScan(draft, code, ctx);
        draft = last?.draft ?? draft;
    }
    return { draft, last, bins: Object.fromEntries(draft.rows.map((r) => [r.rmaNumber, r.binId])) };
}

describe('applyScan: urutan scan (Issue #101)', () => {
    it('RMA lalu bin, satu per satu', () => {
        const r = scan(['RMA1', 'NOM-01-01-01', 'RMA2', 'LOG-01-01-01']);
        expect(r.bins).toEqual({ RMA1: 'NOM-01-01-01', RMA2: 'LOG-01-01-01' });
        expect(r.draft.activeBinId).toBeNull();
    });

    it('banyak RMA lalu satu bin, dan RMA berikutnya menunggu lagi', () => {
        const many = { ...context, items: Array.from({ length: 21 }, (_, n) => item(n + 1)) };
        const r = scan([...many.items.slice(0, 20).map((i) => i.rmaNumber), 'NOM-01-01-01', 'RMA21'], many);
        expect(Object.values(r.bins).filter((b) => b === 'NOM-01-01-01')).toHaveLength(20);
        expect(r.bins.RMA21).toBeNull();
    });

    it('bin dulu lalu banyak RMA, sampai bin lain di-scan', () => {
        const r = scan(['NOM-01-01-01', 'RMA1', 'RMA2', 'LOG-01-01-01', 'RMA3']);
        expect(r.bins).toEqual({ RMA1: 'NOM-01-01-01', RMA2: 'NOM-01-01-01', RMA3: 'LOG-01-01-01' });
    });

    it('mengenali AWB dan huruf kecil', () => {
        expect(scan(['awb1', 'nom-01-01-01']).bins).toEqual({ RMA1: 'NOM-01-01-01' });
    });
});

describe('applyScan: pengecekan', () => {
    const rejected = (code: string, ctx = context) => {
        const r = scan(['RMA1', code], ctx);
        expect(r.last).toMatchObject({ tone: 'error', text: expect.stringContaining(code) });
        expect(r.bins).toEqual({ RMA1: null });
        expect(r.draft.activeBinId).toBeNull();
    };

    it('menolak bin transit dan bin yang belum terdaftar', () => {
        ['BIN-IB-001', 'BIN-QC-001', 'BIN-OS-001', 'NOM-09-09-09', 'BIN-XX-009'].forEach((code) => rejected(code));
    });

    it('meminta No RMA untuk AWB bersama, walaupun RMA lainnya tidak antre', () => {
        const awbPackages = [
            { rmaNumber: 'RMA2', trackingNumber: 'AWB2' },
            { rmaNumber: 'RMA99', trackingNumber: 'AWB2' },
        ];
        rejected('AWB2', { ...context, awbPackages });
    });

    it('memperingatkan bin beda storage, tetapi tetap mengisinya', () => {
        const r = scan(['RMA1', 'LOG-01-01-01']);
        expect(r.last?.tone).toBe('warn');
        expect(r.bins).toEqual({ RMA1: 'LOG-01-01-01' });
        expect(scan(['LOG-01-01-01', 'RMA1']).last?.tone).toBe('warn');
        const noStorage = { ...context, items: [item(1, { binType: null })] };
        expect(scan(['RMA1', 'LOG-01-01-01'], noStorage).last?.tone).toBe('ok');
    });

    it('RMA yang sudah di daftar tidak berubah walaupun ada bin aktif', () => {
        const r = scan(['RMA1', 'NOM-01-01-01', 'LOG-01-01-01', 'RMA1']);
        expect(r.last).toMatchObject({ tone: 'warn', text: expect.stringContaining('NOM-01-01-01') });
        expect(r.bins).toEqual({ RMA1: 'NOM-01-01-01' });
    });

    it('kode di luar antrean ditanyakan ke server, termasuk nomor RMA berformat tanggal', () => {
        expect(scan(['RMA77']).last).toBeNull();
        expect(scan(['RMA-20261124-00042']).last).toBeNull();
    });

    it('barang yang belum dinilai QC tidak masuk daftar', () => {
        const r = scan(['RMA1'], { ...context, items: [item(1, { graded: false })] });
        expect(r.last?.tone).toBe('error');
        expect(r.draft.rows).toEqual([]);
    });

    it('menolak barang di atas batas sekali simpan', () => {
        const items = Array.from({ length: MAX_PUTAWAY_ITEMS + 1 }, (_, n) => item(n + 1));
        const full = addItems(EMPTY_PUTAWAY, items.slice(0, -1), { items, bins }).draft;
        expect(full.rows).toHaveLength(MAX_PUTAWAY_ITEMS);
        const over = addItems(full, items.slice(-1), { items, bins });
        expect(over.tone).toBe('error');
        expect(over.draft.rows).toHaveLength(MAX_PUTAWAY_ITEMS);
    });
});

describe('binProblem dan notWaitingReason', () => {
    it('hanya bin transit yang ditolak', () => {
        expect(bins.filter((b) => binProblem(b)).map((b) => b.code)).toEqual(['BIN-IB-001', 'BIN-QC-001', 'BIN-OS-001']);
    });

    it('membedakan tersimpan, ditahan, belum diterima, dan sudah keluar', () => {
        const at = (stage: Parameters<typeof notWaitingReason>[0]['stage'], label = '', over = {}) =>
            notWaitingReason({ stage, label, released: false, held: false, ...over });
        expect(at('STORED', 'NOM-01-01-01')).toContain('NOM-01-01-01');
        expect(at('WAITING_SC', '', { held: true })).toContain('ditahan');
        expect(at('WAITING_SC')).toContain('belum diterima');
        expect(at('QC', 'QC')).toContain('belum diterima');
        expect(at('STORED', 'NOM-01-01-01', { released: true })).toContain('keluar');
    });
});

describe('putawayBlock (Issue #109)', () => {
    it('kosong hanya untuk barang yang akan masuk antrean', () => {
        expect(putawayBlock({ graded: true, rmaStatus: 'GRADED' })).toBeNull();
        expect(putawayBlock({ graded: true, rmaStatus: 'DISPOSITION_PENDING' })).toBeNull();
        expect(putawayBlock({ graded: true, rmaStatus: 'SETTLED' })).toContain('QC Ulang');
        expect(putawayBlock({ graded: false, rmaStatus: 'GRADED' })).toContain('belum dinilai');
    });
});

describe('parsePutawayDraft', () => {
    it('membaca draft yang utuh dan membuang yang rusak', () => {
        const { draft } = scan(['NOM-01-01-01', 'RMA1']);
        expect(parsePutawayDraft(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
        expect(parsePutawayDraft({ rows: [{ itemId: 1 }], activeBinId: null })).toBeNull();
        expect(parsePutawayDraft('x')).toBeNull();
    });
});

describe('isWaitingPutaway', () => {
    const item: PutawayState = {
        packingStatus: 'NOT_APPLICABLE',
        outboundReleasedAt: null,
        currentBin: null,
        dispositionActions: [],
        inspectionRecords: [{ shipment: { warehouseReceivedAt: at(2) } }],
        returnOrder: { warehouseReceivedAt: at(2) },
        atReQc: false,
        blocked: false,
    };
    const rack = { binType: 'KEEP_LOG' };

    it('menunggu putaway setelah diterima SC, termasuk bila masih tercatat di staging', () => {
        expect(isWaitingPutaway(item)).toBe(true);
        expect(isWaitingPutaway({ ...item, currentBin: { binType: 'INBOUND_STAGING' } })).toBe(true);
    });

    it('kedatangan yang belum diterima tidak ikut walaupun kedatangan sebelumnya sudah', () => {
        expect(isWaitingPutaway({ ...item, inspectionRecords: [{ shipment: { warehouseReceivedAt: null } }] })).toBe(false);
    });

    it('memakai waktu terima RMA untuk data lama tanpa kedatangan', () => {
        const legacy = { ...item, inspectionRecords: [{ shipment: null }] };
        expect(isWaitingPutaway(legacy)).toBe(true);
        expect(scReceivedAt(legacy)).toEqual(at(2));
        // Kedatangan yang dinilai terakhir yang berlaku, bukan RMA-nya.
        expect(scReceivedAt({ ...item, inspectionRecords: [{ shipment: { warehouseReceivedAt: at(5) } }] })).toEqual(at(5));
    });

    it('barang di rak hanya antre lagi bila diterima ulang setelah disimpan', () => {
        const stored = { ...item, currentBin: rack };
        expect(isWaitingPutaway({ ...stored, dispositionActions: [{ executedAt: at(3) }] })).toBe(false);
        expect(isWaitingPutaway({ ...stored, dispositionActions: [{ executedAt: at(1) }] })).toBe(true);
    });

    it('melewatkan ship-out, sudah keluar, QC ulang, dan investigasi', () => {
        expect(isWaitingPutaway({ ...item, packingStatus: 'PENDING_PACKING' })).toBe(false);
        expect(isWaitingPutaway({ ...item, outboundReleasedAt: at(3) })).toBe(false);
        expect(isWaitingPutaway({ ...item, atReQc: true })).toBe(false);
        expect(isWaitingPutaway({ ...item, blocked: true })).toBe(false);
    });
});

describe('putawaySchema', () => {
    const row = { returnItemId: 'i1', destinationBinId: 'b1' };
    it('menolak daftar kosong dan barang ganda', () => {
        expect(putawaySchema.safeParse({ items: [row] }).success).toBe(true);
        expect(putawaySchema.safeParse({ items: [] }).success).toBe(false);
        expect(putawaySchema.safeParse({ items: [row, row] }).success).toBe(false);
    });
});

describe('putaway satu box (Issue #123)', () => {
    const box = { id: 'b1', rmaNumbers: ['RMA1', 'RMA2'] };
    const boxed = { ...context, items: [item(1, { box }), item(2, { box }), item(3)] };

    it('scan satu RMA membawa seluruh isi box ke bin yang sama', () => {
        expect(scan(['NOM-01-01-01', 'RMA2'], boxed).draft.rows).toEqual([
            { itemId: 'i1', rmaNumber: 'RMA1', binId: 'NOM-01-01-01' },
            { itemId: 'i2', rmaNumber: 'RMA2', binId: 'NOM-01-01-01' },
        ]);
        expect(scan(['RMA3'], boxed).draft.rows).toHaveLength(1);
    });
});

describe('dua barang dari RMA yang sama (Issue #139)', () => {
    const claim = (itemId: string, binType: string, over: Partial<StorageClaim> = {}): StorageClaim => ({
        itemId, arrivalId: itemId === 'i1' ? null : 's2', binType, binCode: null, position: 'Menunggu Putaway', ticketNumber: null, ...over,
    });
    const main = item(1);
    const extra = (binType: string) =>
        item(2, { rmaNumber: 'RMA1', arrivalId: 's2', origin: 'Follow-up #2 · Kelengkapan', storage: 'Keep Log', binType });
    const pair = (second = extra('KEEP_LOG')) => {
        const claims = [claim('i1', 'NOT_MATCH'), claim('i2', second.binType!)];
        return { ...context, items: [{ ...main, claims }, { ...second, claims }] };
    };
    const rows = (r: ReturnType<typeof scan>) => r.draft.rows.map((row) => [row.itemId, row.binId]);

    it('scan RMA memilih barang yang storage-nya cocok dengan rak yang di-scan', () => {
        expect(rows(scan(['LOG-01-01-01', 'RMA1'], pair()))).toEqual([['i2', 'LOG-01-01-01']]);
        expect(rows(scan(['NOM-01-01-01', 'RMA1', 'LOG-01-01-01', 'RMA1'], pair()))).toEqual([['i1', 'NOM-01-01-01'], ['i2', 'LOG-01-01-01']]);
    });

    it('tanpa rak, atau rak yang tidak cocok, petugas diminta menunjuk barangnya', () => {
        const first = scan(['RMA1'], pair());
        expect(first.last).toMatchObject({ tone: 'error', text: expect.stringContaining('Keep Log (Follow-up #2 · Kelengkapan)') });
        expect(first.last?.text).toContain('Scan raknya dulu');
        expect(rows(first)).toEqual([]);
        const other = { ...pair(), bins: [...bins, bin('KWH-01-01-01', 'KEEP_WH')] };
        expect(scan(['KWH-01-01-01', 'RMA1'], other).last).toMatchObject({ tone: 'error', text: expect.stringContaining('tidak menunjuk satu barang') });
    });

    it('AWB paket hanya menunjuk barang yang dibawanya', () => {
        expect(rows(scan(['AWB2', 'LOG-01-01-01'], pair()))).toEqual([['i2', 'LOG-01-01-01']]);
    });

    it('menolak rak di storage yang sudah berisi RMA yang sama', () => {
        const stored = { ...context, items: [item(2, { rmaNumber: 'RMA1', arrivalId: 's2', claims: [claim('i1', 'NOT_MATCH', { binCode: 'NOM-02-02-02' })] })] };
        for (const codes of [['RMA1', 'NOM-01-01-01'], ['NOM-01-01-01', 'RMA1']]) {
            const r = scan(codes, stored);
            expect(r.last).toMatchObject({ tone: 'error', text: expect.stringContaining('RMA1 sudah ada di Notmatch (rak NOM-02-02-02). Minta QC Ulang') });
            expect(r.draft.rows.filter((row) => row.binId)).toEqual([]);
        }
        expect(rows(scan(['RMA1', 'LOG-01-01-01'], stored))).toEqual([['i2', 'LOG-01-01-01']]);
    });

    it('bin yang dipilih di daftar dihitung, bukan storage dari QC', () => {
        const ctx = { ...pair(), bins: [...bins, bin('KWH-01-01-01', 'KEEP_WH')] };
        // i2 dipindah ke Keep WH lewat daftar, jadi Keep Log bebas untuk i1, tetapi Keep WH tidak.
        expect(rows(scan(['AWB2', 'KWH-01-01-01', 'AWB1', 'LOG-01-01-01'], ctx))).toEqual([['i2', 'KWH-01-01-01'], ['i1', 'LOG-01-01-01']]);
        const clash = scan(['AWB2', 'KWH-01-01-01', 'AWB1', 'KWH-01-01-01'], ctx);
        expect(clash.last).toMatchObject({ tone: 'error', text: expect.stringContaining('daftar putaway ini') });
        expect(rows(clash)).toEqual([['i2', 'KWH-01-01-01'], ['i1', null]]);
    });
});
