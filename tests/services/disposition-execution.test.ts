import { describe, it, expect } from 'vitest';
import { createDispositionSchema } from '@/lib/validators/schemas';
import { RmaStateMachine } from '@/services/rma-service';
import { RmaStatus } from '@/types/domain';

describe('Disposition Execution Module Unit Tests', () => {
  describe('createDispositionSchema (Zod Validation)', () => {
    const validPayload = {
      returnItemId: 'item-001',
      actionType: 'RESTOCK',
      destinationBinId: 'bin-rs-001',
      merchantDispatchTrackingNumber: null,
      notes: 'Barang mulus, langsung masuk rak utama.',
    };

    it('harus lolos validasi untuk payload RESTOCK yang lengkap', () => {
      const res = createDispositionSchema.safeParse(validPayload);
      expect(res.success).toBe(true);
    });

    it('harus lolos validasi untuk RETURN_TO_MERCHANT dengan nomor resi balik', () => {
      const res = createDispositionSchema.safeParse({
        returnItemId: 'item-002',
        actionType: 'RETURN_TO_MERCHANT',
        destinationBinId: 'bin-mr-001',
        merchantDispatchTrackingNumber: 'RTM-JNE-991122',
        notes: 'Dikirim balik ke seller Ventela.',
      });
      expect(res.success).toBe(true);
    });

    it('harus menolak jika returnItemId kosong atau spasi saja', () => {
      const res = createDispositionSchema.safeParse({
        ...validPayload,
        returnItemId: '   ',
      });
      expect(res.success).toBe(false);
    });

    it('harus menolak jika destinationBinId kosong', () => {
      const res = createDispositionSchema.safeParse({
        ...validPayload,
        destinationBinId: '',
      });
      expect(res.success).toBe(false);
    });

    it('harus menolak jika actionType tidak valid', () => {
      const res = createDispositionSchema.safeParse({
        ...validPayload,
        actionType: 'SELL_ON_EBAY',
      });
      expect(res.success).toBe(false);
    });
  });

  describe('Disposition State Machine Transitions (ADR-002)', () => {
    it('harus mengizinkan transisi GRADED -> DISPOSITION_PENDING -> SETTLED', () => {
      expect(RmaStateMachine.canTransition(RmaStatus.GRADED, RmaStatus.DISPOSITION_PENDING)).toBe(true);
      expect(RmaStateMachine.canTransition(RmaStatus.DISPOSITION_PENDING, RmaStatus.SETTLED)).toBe(true);
    });

    it('harus menolak eksekusi langsung dari RECEIVED/UNBOXED/UNDER_INSPECTION ke SETTLED', () => {
      expect(RmaStateMachine.canTransition(RmaStatus.RECEIVED, RmaStatus.SETTLED)).toBe(false);
      expect(RmaStateMachine.canTransition(RmaStatus.UNBOXED, RmaStatus.SETTLED)).toBe(false);
      expect(RmaStateMachine.canTransition(RmaStatus.UNDER_INSPECTION, RmaStatus.SETTLED)).toBe(false);
    });

    it('harus menganggap SETTLED sebagai status final (tidak bisa diubah lagi)', () => {
      expect(RmaStateMachine.getNextStatuses(RmaStatus.SETTLED)).toEqual([]);
      expect(() => {
        RmaStateMachine.validateTransition(RmaStatus.SETTLED, RmaStatus.GRADED);
      }).toThrowError(/sudah final/);
    });
  });
});
