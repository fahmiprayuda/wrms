import { describe, it, expect } from 'vitest';
import {
    canReceiveForSc,
    completeChecklistSchema,
    effectiveWeightKg,
    isScPending,
    isStaleMatch,
    judgeChecklistEntry,
    resolveDiscrepancySchema,
    scGroups,
} from '@/lib/sc-checklist';
import { createScHandoverSchema, scManifestRows } from '@/services/warehouse-handover-service';

const match = { result: 'MATCH' as const, returnItemId: 'o1', countedQty: 2 };
const mismatch = { result: 'MISMATCH' as const, returnItemId: 'o1', reasons: ['ITEM' as const], note: 'warna beda' };
const parses = (entry: unknown) => completeChecklistSchema.safeParse({ manifestId: 'm1', entries: [entry] }).success;

describe('schema checklist SC (Issue #67)', () => {
    it('menerima RMA cocok tanpa berat', () => {
        expect(parses(match)).toBe(true);
    });

    it('mewajibkan catatan, jenis selisih, dan angka yang sesuai jenisnya', () => {
        expect(parses(mismatch)).toBe(true);
        expect(parses({ ...mismatch, note: '  ' })).toBe(false);
        expect(parses({ ...mismatch, reasons: [] })).toBe(false);
        expect(parses({ ...mismatch, reasons: ['QTY'] })).toBe(false);
        expect(parses({ ...mismatch, reasons: ['WEIGHT'] })).toBe(false);
        expect(parses({ ...mismatch, reasons: ['WEIGHT'], reweighedKg: 0 })).toBe(false);
        expect(parses({ ...mismatch, reasons: ['WEIGHT'], reweighedKg: 0.7 })).toBe(true);
        expect(parses({ ...mismatch, reasons: ['WEIGHT'], reweighedKg: 1001 })).toBe(false);
    });

    it('menolak RMA ganda dan menerima checklist tanpa centang sama sekali', () => {
        expect(completeChecklistSchema.safeParse({ manifestId: 'm1', entries: [match, mismatch] }).success).toBe(false);
        expect(completeChecklistSchema.parse({ manifestId: 'm1', entries: [] }).unlistedCodes).toEqual([]);
    });

    it('mewajibkan catatan saat selisih diselesaikan, berat boleh kosong', () => {
        const base = { returnItemId: 'o1', countedQty: 2 };
        expect(resolveDiscrepancySchema.safeParse({ ...base, note: 'ketemu di meja QC' }).success).toBe(true);
        expect(resolveDiscrepancySchema.safeParse({ ...base, note: '' }).success).toBe(false);
    });
});

describe('catatan SC (Issue #99)', () => {
    const parse = (scNotes: unknown) => completeChecklistSchema.safeParse({ manifestId: 'm1', entries: [], scNotes });

    it('boleh tidak ada, dan boleh untuk RMA yang tidak dicentang', () => {
        expect(completeChecklistSchema.parse({ manifestId: 'm1', entries: [] }).scNotes).toEqual([]);
        expect(parse([{ returnItemId: 'o1', note: ' dus penyok ' }]).data?.scNotes).toEqual([{ returnItemId: 'o1', note: 'dus penyok' }]);
    });

    it('menolak catatan kosong, terlalu panjang, dan ganda', () => {
        expect(parse([{ returnItemId: 'o1', note: ' ' }]).success).toBe(false);
        expect(parse([{ returnItemId: 'o1', note: 'x'.repeat(500) }]).success).toBe(true);
        expect(parse([{ returnItemId: 'o1', note: 'x'.repeat(501) }]).success).toBe(false);
        expect(parse([{ returnItemId: 'o1', note: 'a' }, { returnItemId: 'o1', note: 'b' }]).success).toBe(false);
    });
});

describe('judgeChecklistEntry', () => {
    const expected = { quantity: 2, physicalPcs: null, weightKg: 7 };

    it('RMA cocok diterima', () => {
        expect(judgeChecklistEntry('RMA1', expected, match)).toMatchObject({ status: 'MATCHED', actualQty: 2, notes: null });
    });

    it('RMA yang tidak dicentang tidak pernah dianggap diterima', () => {
        expect(judgeChecklistEntry('RMA1', expected, undefined)).toMatchObject({ status: 'DISCREPANCY', actualQty: 0 });
    });

    it('menolak klaim cocok bila qty beda dengan data', () => {
        expect(() => judgeChecklistEntry('RMA1', expected, { ...match, countedQty: 1 })).toThrow(/qty fisik 1/);
    });

    it('mencatat salah ketik berat sebagai selisih dengan hasil timbang ulang', () => {
        const outcome = judgeChecklistEntry('RMA1', expected, {
            ...mismatch,
            reasons: ['WEIGHT'],
            reweighedKg: 0.7,
            note: 'typo',
        });
        expect(outcome).toMatchObject({ status: 'DISCREPANCY', actualWeightKg: 0.7, actualQty: null });
        expect(outcome.notes).toBe('Berat: data 7 kg, timbang ulang 0.7 kg. Catatan: typo');
        expect(effectiveWeightKg({ weightKg: 7, scActualWeightKg: outcome.actualWeightKg })).toBe(0.7);
        expect(effectiveWeightKg({ weightKg: 7, scActualWeightKg: null })).toBe(7);
    });
});

describe('isi per qty (Issue #115)', () => {
    const expected = { quantity: 2, physicalPcs: 18, weightKg: null };
    const pcsMismatch = { ...mismatch, reasons: ['PCS' as const], countedPcs: 17, note: 'plastiknya sobek' };

    it('selisih isi mencatat angka QC dan hasil hitung SC', () => {
        const outcome = judgeChecklistEntry('RMA1', expected, pcsMismatch);
        expect(outcome).toMatchObject({ status: 'DISCREPANCY', actualQty: null });
        expect(outcome.notes).toBe('Isi: data 18 pcs, fisik 17 pcs. Catatan: plastiknya sobek');
        expect(parses({ ...pcsMismatch, countedPcs: undefined })).toBe(false);
        expect(parses(pcsMismatch)).toBe(true);
    });

    it('barang tanpa data isi tidak bisa ditandai isi beda', () => {
        expect(() => judgeChecklistEntry('RMA1', { ...expected, physicalPcs: null }, pcsMismatch)).toThrow(/tidak punya data isi/);
    });

    it('centang cocok tidak berlaku lagi setelah QC mengubah qty atau isinya', () => {
        const checked = { ...match, countedPcs: 18 };
        expect(judgeChecklistEntry('RMA1', expected, checked).status).toBe('MATCHED');
        expect(isStaleMatch(checked, expected)).toBe(false);
        expect(isStaleMatch(pcsMismatch, { ...expected, physicalPcs: 20 })).toBe(false);
        for (const changed of [{ physicalPcs: 20 }, { physicalPcs: null }, { quantity: 3 }]) {
            expect(isStaleMatch(checked, { ...expected, ...changed })).toBe(true);
        }
        expect(() => judgeChecklistEntry('RMA1', { ...expected, physicalPcs: 20 }, checked)).toThrow(/sekarang 20 pcs/);
        expect(() => judgeChecklistEntry('RMA1', { ...expected, physicalPcs: null }, checked)).toThrow(/sekarang kosong/);
        // Centang dari halaman yang dibuka sebelum isinya dicatat.
        expect(() => judgeChecklistEntry('RMA1', expected, match)).toThrow(/sekarang 18 pcs/);
    });
});

describe('berat opsional (Issue #94)', () => {
    it('RMA yang tidak ditimbang tidak bisa ditandai berat beda', () => {
        const weight = { ...mismatch, reasons: ['WEIGHT' as const], reweighedKg: 1 };
        expect(() => judgeChecklistEntry('RMA1', { quantity: 2, physicalPcs: null, weightKg: null }, weight)).toThrow(/tidak ditimbang/);
        expect(judgeChecklistEntry('RMA1', { quantity: 2, physicalPcs: null, weightKg: null }, match).status).toBe('MATCHED');
    });

    it('serah terima menerima berat kosong dan menolak berat di luar batas', () => {
        const parse = (weightKg?: unknown) =>
            createScHandoverSchema.safeParse({ receivedByScId: 'u1', items: [{ returnItemId: 'o1', weightKg }] });
        expect(parse().data?.items[0].weightKg).toBeNull();
        expect(parse(null).data?.items[0].weightKg).toBeNull();
        expect(parse(1000).success).toBe(true);
        for (const kg of [0, -1, 1000.5, '1']) expect(parse(kg).success).toBe(false);
    });
});

describe('box bersama saat serah terima (Issue #123)', () => {
    it('isi box harus ikut diserahkan, minimal dua RMA, dan tidak ganda', () => {
        const parse = (boxes?: string[][]) =>
            createScHandoverSchema.safeParse({ receivedByScId: 'u1', items: ['o1', 'o2', 'o3'].map((returnItemId) => ({ returnItemId })), boxes });
        const error = (boxes: string[][]) => parse(boxes).error?.issues[0].message;
        expect(parse().data?.boxes).toEqual([]);
        expect(parse([['o1', 'o2']]).success).toBe(true);
        expect(error([['o1']])).toMatch(/minimal berisi 2 RMA/);
        expect(error([['o1', 'o9']])).toMatch(/ikut diserahkan semuanya/);
        expect(error([['o1', 'o2'], ['o2', 'o3']])).toMatch(/satu box/);
    });
});

describe('canReceiveForSc', () => {
    it('hanya Operator dan Warehouse Lead, selain yang menyerahkan', () => {
        const can = (role: string, id = 'u1') => canReceiveForSc({ id, role }, 'giver');
        expect(can('OPERATOR')).toBe(true);
        expect(can('WAREHOUSE_LEAD')).toBe(true);
        for (const role of ['QC_INSPECTOR', 'REVERSE_LOGISTIC', 'SUPER_ADMIN']) expect(can(role)).toBe(false);
        expect(can('WAREHOUSE_LEAD', 'giver')).toBe(false);
    });
});

describe('scManifestRows', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 24, h));
    const record = (h: number, qcCategoryLabel: string) => ({
        inspectedAt: at(h), qcCategoryLabel, notes: null, physicalCondition: 'ok', physicalQuantity: null,
    });
    const item = (createdAt: Date, over = {}) => ({
        sku: 'S', productName: 'Kipas', quantity: 1, createdAt, outboundReleasedAt: null, packerHandoverAt: null,
        dispositionActions: [], inspectionRecords: [], ...over,
    });
    const rows = (createdAt: Date, scValidationStatus: string, returnItems: unknown[]) =>
        scManifestRows({
            createdAt,
            returnOrders: [],
            returnShipments: [{ weightKg: null, scValidationStatus, scValidatedBy: null, returnOrder: { id: 'o1', rmaNumber: 'RMA1', returnItems } }],
        } as unknown as Parameters<typeof scManifestRows>[0]);

    it('memakai barang dan hasil QC pada saat diserahkan, walaupun barangnya balik lagi', () => {
        const items = [
            item(at(1), { outboundReleasedAt: at(5), inspectionRecords: [record(2, 'Keep WH')] }),
            item(at(6), { inspectionRecords: [record(7, 'BKP')] }),
        ];
        expect(rows(at(3), 'MATCHED', items).map((r) => r.storage)).toEqual(['Keep WH']);
        expect(rows(at(8), 'PENDING', items).map((r) => r.storage)).toEqual(['BKP']);
    });

    it('urutan baris mengikuti nomor RMA, bukan urutan dari database', () => {
        const shipment = (rmaNumber: string) => ({
            weightKg: null, scValidationStatus: 'MATCHED', scValidatedBy: null, returnOrder: { id: rmaNumber, rmaNumber, returnItems: [item(at(1))] },
        });
        const manifest = { createdAt: at(3), returnOrders: [], returnShipments: ['RMA10', 'RMA2', 'RMA1'].map(shipment) };
        const result = scManifestRows(manifest as unknown as Parameters<typeof scManifestRows>[0]);
        expect(result.map((r) => r.rmaNumber)).toEqual(['RMA1', 'RMA2', 'RMA10']);
    });

    it('tanda ditahan tetap ada setelah selisih selesai', () => {
        const held = (status: string) => rows(at(3), status, [item(at(1))])[0].held;
        expect([held('DISCREPANCY'), held('RESOLVED'), held('MATCHED'), held('PENDING')]).toEqual([true, true, false, false]);
    });
});

describe('scGroups: satu baris per barang (Issue #139)', () => {
    const arrival = (id: string, shipmentType = 'MAIN', returnItemId?: string) => ({ id, shipmentType, rlInstruction: returnItemId ? { returnItemId } : null });
    const first = { id: 'i1', arrivalId: null };
    const second = { id: 'i2', arrivalId: 's2' };
    const groups = (items: { id: string; arrivalId: string | null }[], arrivals: ReturnType<typeof arrival>[]) =>
        scGroups(items, arrivals).map((g) => [g.returnItemId, g.items.map((i) => i.id), g.arrivals.map((a) => a.id)]);

    it('paket pertama dan susulannya jadi dua baris dengan kedatangan masing-masing', () => {
        expect(groups([first, second], [arrival('s1'), arrival('s2', 'SUPPLEMENTARY')])).toEqual([
            ['i1', ['i1'], ['s1']],
            ['i2', ['i2'], ['s2']],
        ]);
    });

    it('putaran QC ulang membawa barang di tiketnya', () => {
        expect(groups([first, second], [arrival('r1', 'RE_QC', 'i2')])).toEqual([['i2', ['i2'], ['r1']]]);
    });

    it('data lama: susulan tanpa barang sendiri ikut baris barang pertama, dan beberapa SKU tetap bersama', () => {
        const sku2 = { id: 'i9', arrivalId: null };
        expect(groups([first, sku2], [arrival('s1'), arrival('s2', 'SUPPLEMENTARY')])).toEqual([['i1', ['i1', 'i9'], ['s1', 's2']]]);
        expect(groups([first], [])).toEqual([['i1', ['i1'], []]]);
        expect(groups([], [])).toEqual([]);
    });
});

describe('isScPending', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 24, h));
    const item = {
        packingStatus: 'NOT_APPLICABLE',
        currentBinId: null,
        outboundReleasedAt: null,
        dispositionActions: [],
        inspectionRecords: [{ inspectedAt: at(1) }],
    };

    it('melewatkan barang ship-out, sudah keluar, hilang, dan sudah tersimpan', () => {
        expect(isScPending(item)).toBe(true);
        expect(isScPending({ ...item, packingStatus: 'PENDING_PACKING' })).toBe(false);
        expect(isScPending({ ...item, outboundReleasedAt: at(2) })).toBe(false);
        expect(isScPending({ ...item, mergedIntoId: 'i1' })).toBe(false);
        expect(isScPending({ ...item, investigations: [{ status: 'CLOSED_LOST' }] })).toBe(false);
        const stored = { ...item, currentBinId: 'b1', dispositionActions: [{ actionType: 'RESTOCK', executedAt: at(2) }] };
        expect(isScPending(stored)).toBe(false);
        expect(isScPending({ ...stored, inspectionRecords: [{ inspectedAt: at(3) }] })).toBe(true);
    });
});
