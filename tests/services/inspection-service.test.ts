import { describe, it, expect } from 'vitest';
import { RmaStateMachine, DispositionService } from '@/services/rma-service';
import { RmaStatus, InspectionGrade, ItemOwnership } from '@/types/domain';
import { isShipOutDisposition } from '@/constants/rma';

describe('Inspection Module Unit Tests', () => {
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
    describe('TD / First Party (1P Stok Gudang)', () => {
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
        expect(result.targetBinType).toBe('OUTBOUND_STAGING');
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

  describe('Auto-Execute Ship-Out saat QC Selesai (ADR-013/014/015, Issue #23)', () => {
    /**
     * Replikasi pure-logic gate dari recordInspection step 6b, karena
     * recordInspection sendiri butuh koneksi DB nyata (prisma.$transaction)
     * untuk ditest end-to-end, mengikuti konvensi testing project ini
     * (lihat tests/services/disposition-execution.test.ts).
     */
    function shouldAutoExecute(actionType: string, packingStatus: string): boolean {
      return isShipOutDisposition(actionType) && packingStatus === 'NOT_APPLICABLE';
    }

    it('rekomendasi MERCHANT (ownership) menghasilkan actionType ship-out yang wajib auto-execute', () => {
      const result = DispositionService.determine(ItemOwnership.MERCHANT, InspectionGrade.GRADE_A);
      expect(result.actionType).toBe('RETURN_TO_MERCHANT');
      expect(shouldAutoExecute(result.actionType, 'NOT_APPLICABLE')).toBe(true);
    });

    it('rekomendasi storage (1P/FBB) TIDAK boleh auto-execute (no regression)', () => {
      const result1p = DispositionService.determine(ItemOwnership.FIRST_PARTY, InspectionGrade.GRADE_A);
      expect(shouldAutoExecute(result1p.actionType, 'NOT_APPLICABLE')).toBe(false);

      const resultFbb = DispositionService.determine(ItemOwnership.FBB, InspectionGrade.GRADE_D);
      expect(shouldAutoExecute(resultFbb.actionType, 'NOT_APPLICABLE')).toBe(false);
    });

    it('item yang packingStatus SUDAH bukan NOT_APPLICABLE harus di-skip (guard Re-QC, ADR-015)', () => {
      expect(shouldAutoExecute('RETURN_TO_MERCHANT', 'PENDING_PACKING')).toBe(false);
      expect(shouldAutoExecute('RETURN_TO_MERCHANT', 'PACKED')).toBe(false);
      expect(shouldAutoExecute('RETURN_TO_CUSTOMER', 'READY_TO_PACK')).toBe(false);
    });

    it('RETURN_TO_CUSTOMER juga harus auto-execute seperti RETURN_TO_MERCHANT', () => {
      expect(shouldAutoExecute('RETURN_TO_CUSTOMER', 'NOT_APPLICABLE')).toBe(true);
    });
  });

  describe('findAvailableBinByType — Bin Selection Logic (ADR-014)', () => {
    /**
     * Replikasi pure-logic dari findAvailableBinByType di disposition-execution-service.ts
     * (fetch-then-filter-in-JS, karena Prisma tidak bisa compare 2 kolom langsung di where).
     */
    function pickAvailableBin(bins: Array<{ code: string; currentOccupancy: number; capacity: number }>) {
      return bins.find((b) => b.currentOccupancy < b.capacity) || null;
    }

    it('harus memilih bin pertama yang masih punya slot kosong', () => {
      const bins = [
        { code: 'BIN-OS-001', currentOccupancy: 80, capacity: 80 },
        { code: 'BIN-OS-002', currentOccupancy: 10, capacity: 80 },
      ];
      expect(pickAvailableBin(bins)?.code).toBe('BIN-OS-002');
    });

    it('harus return null kalau SEMUA bin penuh (recordInspection wajib throw Error di kasus ini)', () => {
      const bins = [
        { code: 'BIN-OS-001', currentOccupancy: 80, capacity: 80 },
        { code: 'BIN-OS-002', currentOccupancy: 50, capacity: 50 },
      ];
      expect(pickAvailableBin(bins)).toBeNull();
    });

    it('harus return null kalau tidak ada bin sama sekali untuk binType tsb', () => {
      expect(pickAvailableBin([])).toBeNull();
    });
  });
});
