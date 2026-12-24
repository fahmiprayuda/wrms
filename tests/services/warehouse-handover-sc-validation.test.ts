import { describe, it, expect } from 'vitest';
import {
    completeChecklistSchema,
    effectiveWeightKg,
    isScPending,
    judgeChecklistEntry,
    resolveDiscrepancySchema,
} from '@/lib/sc-checklist';

const match = { result: 'MATCH' as const, orderId: 'o1', countedQty: 2 };
const mismatch = { result: 'MISMATCH' as const, orderId: 'o1', reasons: ['ITEM' as const], note: 'warna beda' };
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
    });

    it('menolak RMA ganda dan menerima checklist tanpa centang sama sekali', () => {
        expect(completeChecklistSchema.safeParse({ manifestId: 'm1', entries: [match, mismatch] }).success).toBe(false);
        expect(completeChecklistSchema.parse({ manifestId: 'm1', entries: [] }).unlistedCodes).toEqual([]);
    });

    it('mewajibkan catatan saat selisih diselesaikan, berat boleh kosong', () => {
        const base = { orderId: 'o1', countedQty: 2 };
        expect(resolveDiscrepancySchema.safeParse({ ...base, note: 'ketemu di meja QC' }).success).toBe(true);
        expect(resolveDiscrepancySchema.safeParse({ ...base, note: '' }).success).toBe(false);
    });
});

describe('judgeChecklistEntry', () => {
    const expected = { quantity: 2, weightKg: 7 };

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
        expect(isScPending({ ...item, investigations: [{ status: 'CLOSED_LOST' }] })).toBe(false);
        const stored = { ...item, currentBinId: 'b1', dispositionActions: [{ actionType: 'RESTOCK', executedAt: at(2) }] };
        expect(isScPending(stored)).toBe(false);
        expect(isScPending({ ...stored, inspectionRecords: [{ inspectedAt: at(3) }] })).toBe(true);
    });
});
