import { describe, it, expect } from 'vitest';
import { createInspectionSchema } from '@/lib/validators/schemas';
import { RmaStateMachine, DispositionService } from '@/services/rma-service';
import { RmaStatus, InspectionGrade, ItemOwnership } from '@/types/domain';

describe('Inspection Module Unit Tests', () => {
  describe('createInspectionSchema (Zod Validation)', () => {
    const validPayload = {
      returnItemId: 'item-12345',
      grade: 'GRADE_A',
      physicalCondition: 'Mulus 100%, segel aman, kardus utuh',
      sealIntact: true,
      matchesDescription: true,
      photoUrls: ['https://storage.wrms.id/photos/item-1.jpg'],
      notes: 'Lolos uji fungsi dan kosmetik.',
    };

    it('harus lolos validasi jika semua data lengkap dan benar', () => {
      const res = createInspectionSchema.safeParse(validPayload);
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.grade).toBe('GRADE_A');
        expect(res.data.sealIntact).toBe(true);
      }
    });

    it('harus menolak jika returnItemId kosong', () => {
      const res = createInspectionSchema.safeParse({
        ...validPayload,
        returnItemId: '',
      });
      expect(res.success).toBe(false);
    });

    it('harus menolak jika grade tidak valid (bukan A/B/C/D)', () => {
      const res = createInspectionSchema.safeParse({
        ...validPayload,
        grade: 'GRADE_F',
      });
      expect(res.success).toBe(false);
    });

    it('harus menolak jika deskripsi kondisi fisik kosong', () => {
      const res = createInspectionSchema.safeParse({
        ...validPayload,
        physicalCondition: '   ',
      });
      expect(res.success).toBe(false);
    });

    it('harus menerima tanpa foto (photoUrls default array kosong)', () => {
      const { photoUrls, ...withoutPhotos } = validPayload;
      const res = createInspectionSchema.safeParse(withoutPhotos);
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.photoUrls).toEqual([]);
      }
    });

    it('harus menolak jika format URL foto salah', () => {
      const res = createInspectionSchema.safeParse({
        ...validPayload,
        photoUrls: ['bukan-sebuah-url'],
      });
      expect(res.success).toBe(false);
    });
  });

  describe('QC Status Transitions via RmaStateMachine (ADR-002)', () => {
    it('harus mengizinkan alur inspeksi: RECEIVED -> UNBOXED -> UNDER_INSPECTION -> GRADED', () => {
      expect(RmaStateMachine.canTransition(RmaStatus.RECEIVED, RmaStatus.UNBOXED)).toBe(true);
      expect(RmaStateMachine.canTransition(RmaStatus.UNBOXED, RmaStatus.UNDER_INSPECTION)).toBe(true);
      expect(RmaStateMachine.canTransition(RmaStatus.UNDER_INSPECTION, RmaStatus.GRADED)).toBe(true);
    });

    it('harus menolak lompatan status ilegal dari RECEIVED langsung ke GRADED tanpa unboxing/inspeksi', () => {
      expect(RmaStateMachine.canTransition(RmaStatus.RECEIVED, RmaStatus.GRADED)).toBe(false);
      expect(() => {
        RmaStateMachine.validateTransition(RmaStatus.RECEIVED, RmaStatus.GRADED);
      }).toThrowError(/Transisi ilegal/);
    });

    it('harus mengizinkan transisi lanjutan dari GRADED ke DISPOSITION_PENDING', () => {
      expect(RmaStateMachine.canTransition(RmaStatus.GRADED, RmaStatus.DISPOSITION_PENDING)).toBe(true);
    });
  });

  describe('Auto-Disposition Recommendation per Trade Type (Strategy Pattern - ADR-001)', () => {
    describe('TD / First Party (1P Stok Gudang Blibli)', () => {
      it('Grade A -> RESTOCK ke bin normal', () => {
        const result = DispositionService.determine(ItemOwnership.FIRST_PARTY, InspectionGrade.GRADE_A);
        expect(result.actionType).toBe('RESTOCK');
        expect(result.targetBinType).toBe('RESTOCK');
        expect(result.requiresMerchantNotification).toBe(false);
      });

      it('Grade B -> CLEARANCE_SALE (Bazaar / Cuci Gudang)', () => {
        const result = DispositionService.determine(ItemOwnership.FIRST_PARTY, InspectionGrade.GRADE_B);
        expect(result.actionType).toBe('CLEARANCE_SALE');
        expect(result.targetBinType).toBe('CLEARANCE');
      });

      it('Grade C -> QUARANTINE (Eskalasi Vendor)', () => {
        const result = DispositionService.determine(ItemOwnership.FIRST_PARTY, InspectionGrade.GRADE_C);
        expect(result.actionType).toBe('QUARANTINE');
        expect(result.targetBinType).toBe('QUARANTINE');
      });

      it('Grade D -> SCRAP (Pemusnahan)', () => {
        const result = DispositionService.determine(ItemOwnership.FIRST_PARTY, InspectionGrade.GRADE_D);
        expect(result.actionType).toBe('SCRAP');
        expect(result.targetBinType).toBe('SCRAP');
      });
    });

    describe('CC / Merchant Direct (3P Pure Marketplace)', () => {
      it('Grade A -> RETURN_TO_MERCHANT dan butuh notifikasi seller', () => {
        const result = DispositionService.determine(ItemOwnership.MERCHANT, InspectionGrade.GRADE_A);
        expect(result.actionType).toBe('RETURN_TO_MERCHANT');
        expect(result.targetBinType).toBe('MERCHANT_RETURN');
        expect(result.requiresMerchantNotification).toBe(true);
      });

      it('Grade D -> QUARANTINE untuk dispute resolution', () => {
        const result = DispositionService.determine(ItemOwnership.MERCHANT, InspectionGrade.GRADE_D);
        expect(result.actionType).toBe('QUARANTINE');
        expect(result.targetBinType).toBe('QUARANTINE');
        expect(result.requiresMerchantNotification).toBe(true);
      });
    });

    describe('TC / FBB Consignment (Barang Titip Gudang Seller)', () => {
      it('Grade A -> RESTOCK ke bin FBB milik seller dan notifikasi seller', () => {
        const result = DispositionService.determine(ItemOwnership.FBB, InspectionGrade.GRADE_A);
        expect(result.actionType).toBe('RESTOCK');
        expect(result.targetBinType).toBe('RESTOCK');
        expect(result.requiresMerchantNotification).toBe(true);
      });

      it('Grade B -> CLEARANCE_SALE dan notifikasi seller', () => {
        const resB = DispositionService.determine(ItemOwnership.FBB, InspectionGrade.GRADE_B);
        expect(resB.actionType).toBe('CLEARANCE_SALE');
        expect(resB.targetBinType).toBe('CLEARANCE');
        expect(resB.requiresMerchantNotification).toBe(true);
      });

      it('Grade C -> QUARANTINE (menunggu instruksi seller untuk bulk pull-out)', () => {
        const resC = DispositionService.determine(ItemOwnership.FBB, InspectionGrade.GRADE_C);
        expect(resC.actionType).toBe('QUARANTINE');
        expect(resC.targetBinType).toBe('QUARANTINE');
        expect(resC.requiresMerchantNotification).toBe(true);
      });

      it('Grade D -> SCRAP (disposal dengan persetujuan seller)', () => {
        const result = DispositionService.determine(ItemOwnership.FBB, InspectionGrade.GRADE_D);
        expect(result.actionType).toBe('SCRAP');
        expect(result.targetBinType).toBe('SCRAP');
        expect(result.requiresMerchantNotification).toBe(true);
      });
    });
  });
});
