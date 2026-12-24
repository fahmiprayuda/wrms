import { describe, it, expect } from 'vitest';
import {
  FirstPartyDispositionStrategy,
  MerchantDispositionStrategy,
  FbbDispositionStrategy,
  getDispositionStrategy,
} from '@/services/strategies/disposition-strategy';
import type { InspectionGrade } from '@/types/domain';

describe('DispositionStrategy (Strategy Pattern — ADR-001)', () => {
  // ─── 1P (First Party) ───
  describe('FirstPartyDispositionStrategy', () => {
    const strategy = new FirstPartyDispositionStrategy();

    it('ownershipType harus FIRST_PARTY', () => {
      expect(strategy.ownershipType).toBe('FIRST_PARTY');
    });

    it('Grade A → RESTOCK ke bin RESTOCK', () => {
      const result = strategy.determine('GRADE_A');
      expect(result.actionType).toBe('RESTOCK');
      expect(result.targetBinType).toBe('RESTOCK');
      expect(result.requiresMerchantNotification).toBe(false);
    });

    it('Grade B → CLEARANCE_SALE ke bin CLEARANCE', () => {
      const result = strategy.determine('GRADE_B');
      expect(result.actionType).toBe('CLEARANCE_SALE');
      expect(result.targetBinType).toBe('CLEARANCE');
      expect(result.requiresMerchantNotification).toBe(false);
    });

    it('Grade C → QUARANTINE', () => {
      const result = strategy.determine('GRADE_C');
      expect(result.actionType).toBe('QUARANTINE');
      expect(result.targetBinType).toBe('QUARANTINE');
    });

    it('Grade D → SCRAP', () => {
      const result = strategy.determine('GRADE_D');
      expect(result.actionType).toBe('SCRAP');
      expect(result.targetBinType).toBe('SCRAP');
    });

    it('1P tidak pernah butuh notifikasi merchant', () => {
      const grades: InspectionGrade[] = ['GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D'];
      grades.forEach((grade) => {
        const result = strategy.determine(grade);
        expect(result.requiresMerchantNotification).toBe(false);
      });
    });
  });

  // ─── 3P (Pure Merchant) ───
  describe('MerchantDispositionStrategy', () => {
    const strategy = new MerchantDispositionStrategy();

    it('ownershipType harus MERCHANT', () => {
      expect(strategy.ownershipType).toBe('MERCHANT');
    });

    it('Grade A → RETURN_TO_MERCHANT', () => {
      const result = strategy.determine('GRADE_A');
      expect(result.actionType).toBe('RETURN_TO_MERCHANT');
      expect(result.targetBinType).toBe('OUTBOUND_STAGING');
      expect(result.requiresMerchantNotification).toBe(true);
    });

    it('Grade B → RETURN_TO_MERCHANT (merchant handle refurbish)', () => {
      const result = strategy.determine('GRADE_B');
      expect(result.actionType).toBe('RETURN_TO_MERCHANT');
      expect(result.requiresMerchantNotification).toBe(true);
    });

    it('Grade C → RETURN_TO_MERCHANT dengan catatan kerusakan', () => {
      const result = strategy.determine('GRADE_C');
      expect(result.actionType).toBe('RETURN_TO_MERCHANT');
      expect(result.notes).toContain('catatan kerusakan');
    });

    it('Grade D → QUARANTINE (perlu dispute resolution)', () => {
      const result = strategy.determine('GRADE_D');
      expect(result.actionType).toBe('QUARANTINE');
      expect(result.targetBinType).toBe('QUARANTINE');
      expect(result.notes).toContain('dispute');
    });

    it('3P selalu butuh notifikasi merchant', () => {
      const grades: InspectionGrade[] = ['GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D'];
      grades.forEach((grade) => {
        const result = strategy.determine(grade);
        expect(result.requiresMerchantNotification).toBe(true);
      });
    });
  });

  // ─── FBB (Fulfillment by Platform) ───
  describe('FbbDispositionStrategy', () => {
    const strategy = new FbbDispositionStrategy();

    it('ownershipType harus FBB', () => {
      expect(strategy.ownershipType).toBe('FBB');
    });

    it('Grade A → RESTOCK ke merchant dedicated bin (dengan notifikasi)', () => {
      const result = strategy.determine('GRADE_A');
      expect(result.actionType).toBe('RESTOCK');
      expect(result.targetBinType).toBe('RESTOCK');
      expect(result.requiresMerchantNotification).toBe(true);
    });

    it('Grade B → CLEARANCE_SALE (dengan notifikasi merchant)', () => {
      const result = strategy.determine('GRADE_B');
      expect(result.actionType).toBe('CLEARANCE_SALE');
      expect(result.requiresMerchantNotification).toBe(true);
    });

    it('Grade C → QUARANTINE menunggu merchant pull-out', () => {
      const result = strategy.determine('GRADE_C');
      expect(result.actionType).toBe('QUARANTINE');
      expect(result.notes).toContain('merchant');
    });

    it('Grade D → SCRAP (merchant harus acknowledge)', () => {
      const result = strategy.determine('GRADE_D');
      expect(result.actionType).toBe('SCRAP');
      expect(result.targetBinType).toBe('SCRAP');
      expect(result.requiresMerchantNotification).toBe(true);
    });

    it('FBB selalu butuh notifikasi merchant (barangnya milik seller)', () => {
      const grades: InspectionGrade[] = ['GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D'];
      grades.forEach((grade) => {
        const result = strategy.determine(grade);
        expect(result.requiresMerchantNotification).toBe(true);
      });
    });
  });

  // ─── Factory Function ───
  describe('getDispositionStrategy() — Factory', () => {
    it('return FirstPartyDispositionStrategy untuk FIRST_PARTY', () => {
      const strategy = getDispositionStrategy('FIRST_PARTY');
      expect(strategy).toBeInstanceOf(FirstPartyDispositionStrategy);
    });

    it('return MerchantDispositionStrategy untuk MERCHANT', () => {
      const strategy = getDispositionStrategy('MERCHANT');
      expect(strategy).toBeInstanceOf(MerchantDispositionStrategy);
    });

    it('return FbbDispositionStrategy untuk FBB', () => {
      const strategy = getDispositionStrategy('FBB');
      expect(strategy).toBeInstanceOf(FbbDispositionStrategy);
    });

    it('throw error untuk ownership type yang tidak dikenal', () => {
      // @ts-expect-error — deliberately test invalid input
      expect(() => getDispositionStrategy('INVALID')).toThrow('No disposition strategy');
    });
  });
});
