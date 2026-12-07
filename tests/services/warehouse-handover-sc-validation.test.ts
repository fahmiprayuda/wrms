import { describe, it, expect } from 'vitest';
import {
    scValidationEntrySchema,
    recordScValidationSchema,
    resolveScDiscrepancySchema,
} from '@/services/warehouse-handover-service';
import { WEIGHT_DISCREPANCY_ABSOLUTE_KG, WEIGHT_DISCREPANCY_PERCENT } from '@/constants/rma';

const validItem = {
    returnItemId: 'item-001',
    actionType: 'RESTOCK',
    destinationBinId: 'bin-rs-001',
};

const validEntry = {
    orderId: 'order-001',
    shipmentId: null,
    actualWeightKg: 2.05,
    actualQty: 3,
    items: [validItem],
};

describe('SC Validation Schemas (Issue #21)', () => {
    describe('scValidationEntrySchema', () => {
        it('harus lolos validasi untuk entry lengkap', () => {
            const res = scValidationEntrySchema.safeParse(validEntry);
            expect(res.success).toBe(true);
        });

        it('harus menolak jika actualWeightKg bukan angka positif', () => {
            const res = scValidationEntrySchema.safeParse({ ...validEntry, actualWeightKg: -1 });
            expect(res.success).toBe(false);
        });

        it('harus menolak jika actualQty negatif', () => {
            const res = scValidationEntrySchema.safeParse({ ...validEntry, actualQty: -1 });
            expect(res.success).toBe(false);
        });

        it('harus menolak jika items kosong', () => {
            const res = scValidationEntrySchema.safeParse({ ...validEntry, items: [] });
            expect(res.success).toBe(false);
        });

        it('item di dalamnya mengikuti createDispositionSchema (actionType RETURN_TO_CUSTOMER valid)', () => {
            const res = scValidationEntrySchema.safeParse({
                ...validEntry,
                items: [{ ...validItem, actionType: 'RETURN_TO_CUSTOMER' }],
            });
            expect(res.success).toBe(true);
        });
    });

    describe('recordScValidationSchema', () => {
        it('harus lolos validasi untuk manifestId + minimal 1 entry', () => {
            const res = recordScValidationSchema.safeParse({
                manifestId: 'manifest-001',
                entries: [validEntry],
            });
            expect(res.success).toBe(true);
        });

        it('harus menolak jika entries kosong', () => {
            const res = recordScValidationSchema.safeParse({ manifestId: 'manifest-001', entries: [] });
            expect(res.success).toBe(false);
        });
    });

    describe('resolveScDiscrepancySchema', () => {
        it('harus lolos validasi jika discrepancyResolutionNote diisi', () => {
            const res = resolveScDiscrepancySchema.safeParse({
                ...validEntry,
                discrepancyResolutionNote: 'Sudah hitung ulang manual.',
            });
            expect(res.success).toBe(true);
        });

        it('harus menolak jika discrepancyResolutionNote kosong', () => {
            const res = resolveScDiscrepancySchema.safeParse({ ...validEntry, discrepancyResolutionNote: '' });
            expect(res.success).toBe(false);
        });
    });
});

describe('Weight Discrepancy Tolerance Logic (ADR-008)', () => {
    function isMatch(declaredWeightKg: number, actualWeightKg: number, expectedQty: number, actualQty: number) {
        const weightDelta = Math.abs(actualWeightKg - declaredWeightKg);
        const tolerance = Math.max(WEIGHT_DISCREPANCY_ABSOLUTE_KG, declaredWeightKg * WEIGHT_DISCREPANCY_PERCENT);
        return actualQty === expectedQty && weightDelta <= tolerance;
    }

    it('qty tidak cocok HARUS selalu DISCREPANCY walau berat pas', () => {
        expect(isMatch(2.0, 2.0, 3, 2)).toBe(false);
    });

    it('selisih berat dalam toleransi absolut (0.1kg) harus MATCHED', () => {
        expect(isMatch(2.0, 2.09, 3, 3)).toBe(true);
    });

    it('selisih berat di luar toleransi absolut DAN persentase harus DISCREPANCY', () => {
        expect(isMatch(2.0, 2.5, 3, 3)).toBe(false);
    });

    it('untuk berat besar, toleransi persentase (3%) lebih relevan dari toleransi absolut', () => {
        // declared 10kg -> toleransi = max(0.1, 0.3) = 0.3kg
        expect(isMatch(10, 10.25, 1, 1)).toBe(true);
        expect(isMatch(10, 10.5, 1, 1)).toBe(false);
    });
});
