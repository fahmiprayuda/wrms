import { describe, it, expect } from 'vitest';

/**
 * Replikasi pure-logic dari filter `returnItems: { some: { packingStatus: 'NOT_APPLICABLE' } }`
 * yang ditambahkan ke getReadyForScHandover (Issue #23, ADR-015). getReadyForScHandover sendiri
 * butuh koneksi DB nyata untuk ditest end-to-end, jadi kita test aturan keputusannya secara pure.
 */
function isEligibleForScHandover(items: Array<{ packingStatus: string }>): boolean {
    return items.some((item) => item.packingStatus === 'NOT_APPLICABLE');
}

describe('getReadyForScHandover Exclusion Logic (Issue #23, ADR-015)', () => {
    it('order yang SEMUA item-nya sudah ship-out (packingStatus != NOT_APPLICABLE) TIDAK eligible', () => {
        const items = [
            { packingStatus: 'PENDING_PACKING' },
            { packingStatus: 'READY_TO_PACK' },
        ];
        expect(isEligibleForScHandover(items)).toBe(false);
    });

    it('order yang masih ada MINIMAL 1 item storage (NOT_APPLICABLE) TETAP eligible (kasus campuran)', () => {
        const items = [
            { packingStatus: 'PENDING_PACKING' }, // sudah ship-out, auto-executed
            { packingStatus: 'NOT_APPLICABLE' }, // masih storage, belum diproses
        ];
        expect(isEligibleForScHandover(items)).toBe(true);
    });

    it('order yang SEMUA item-nya masih NOT_APPLICABLE (belum ada yang diproses) eligible seperti biasa', () => {
        const items = [{ packingStatus: 'NOT_APPLICABLE' }, { packingStatus: 'NOT_APPLICABLE' }];
        expect(isEligibleForScHandover(items)).toBe(true);
    });

    it('order tanpa item sama sekali tidak eligible (edge case, no items to validate)', () => {
        expect(isEligibleForScHandover([])).toBe(false);
    });
});
