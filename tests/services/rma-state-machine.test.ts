import { describe, it, expect } from 'vitest';
import { RmaStateMachine } from '@/services/rma-service';
import type { RmaStatus } from '@/types/domain';

describe('RmaStateMachine', () => {
  // ─── Valid Transitions ───
  describe('validateTransition() — happy path (transisi yang sah)', () => {
    const validTransitions: [RmaStatus, RmaStatus][] = [
      ['RECEIVED', 'UNBOXED'],
      ['RECEIVED', 'CANCELLED'],
      ['UNBOXED', 'UNDER_INSPECTION'],
      ['UNBOXED', 'CANCELLED'],
      ['UNDER_INSPECTION', 'GRADED'],
      ['GRADED', 'DISPOSITION_PENDING'],
      ['DISPOSITION_PENDING', 'SETTLED'],
    ];

    it.each(validTransitions)(
      'harus mengizinkan transisi: %s → %s',
      (from, to) => {
        expect(() => RmaStateMachine.validateTransition(from, to)).not.toThrow();
      }
    );
  });

  // ─── Invalid Transitions ───
  describe('validateTransition() — illegal transitions (transisi ilegal)', () => {
    const illegalTransitions: [RmaStatus, RmaStatus][] = [
      ['RECEIVED', 'GRADED'],           // loncat 2 step
      ['RECEIVED', 'SETTLED'],           // loncat ke final
      ['UNBOXED', 'SETTLED'],            // loncat ke final
      ['UNDER_INSPECTION', 'RECEIVED'],  // mundur
      ['GRADED', 'RECEIVED'],            // mundur jauh
      ['GRADED', 'UNBOXED'],             // mundur
    ];

    it.each(illegalTransitions)(
      'harus menolak transisi ilegal: %s → %s',
      (from, to) => {
        expect(() => RmaStateMachine.validateTransition(from, to)).toThrow('Transisi ilegal');
      }
    );
  });

  // ─── Final states cannot transition ───
  describe('validateTransition() — final states (status terminal)', () => {
    const finalStates: RmaStatus[] = ['SETTLED', 'CANCELLED'];

    it.each(finalStates)(
      'harus menolak transisi dari status final: %s',
      (finalStatus) => {
        expect(() => RmaStateMachine.validateTransition(finalStatus, 'RECEIVED')).toThrow(
          'sudah final'
        );
      }
    );
  });

  // ─── canTransition() boolean check ───
  describe('canTransition() — boolean helper', () => {
    it('return true untuk transisi valid', () => {
      expect(RmaStateMachine.canTransition('RECEIVED', 'UNBOXED')).toBe(true);
    });

    it('return false untuk transisi ilegal', () => {
      expect(RmaStateMachine.canTransition('RECEIVED', 'SETTLED')).toBe(false);
    });

    it('return false untuk status final', () => {
      expect(RmaStateMachine.canTransition('SETTLED', 'RECEIVED')).toBe(false);
    });
  });

  // ─── getNextStatuses() ───
  describe('getNextStatuses() — daftar status yang bisa dituju', () => {
    it('RECEIVED bisa ke UNBOXED atau CANCELLED', () => {
      const next = RmaStateMachine.getNextStatuses('RECEIVED');
      expect(next).toEqual(['UNBOXED', 'CANCELLED']);
    });

    it('SETTLED tidak bisa ke mana-mana (empty array)', () => {
      const next = RmaStateMachine.getNextStatuses('SETTLED');
      expect(next).toEqual([]);
    });

    it('CANCELLED tidak bisa ke mana-mana (empty array)', () => {
      const next = RmaStateMachine.getNextStatuses('CANCELLED');
      expect(next).toEqual([]);
    });

    it('DISPOSITION_PENDING hanya bisa ke SETTLED', () => {
      const next = RmaStateMachine.getNextStatuses('DISPOSITION_PENDING');
      expect(next).toEqual(['SETTLED']);
    });
  });
});

it('RMA yang belum dinilai hanya bisa selesai bila semua barangnya hilang (Issue #85)', () => {
  expect(RmaStateMachine.canSettle('UNDER_INSPECTION', false)).toBe(false);
  expect(RmaStateMachine.canSettle('UNDER_INSPECTION', true)).toBe(true);
  expect(RmaStateMachine.canSettle('GRADED', false)).toBe(true);
  expect(RmaStateMachine.canSettle('RECEIVED', true)).toBe(false);
  expect(RmaStateMachine.canSettle('SETTLED', true)).toBe(false);
});

describe('statusAfterInspection() — hasil QC baru (Issue #109)', () => {
  const after = (status: RmaStatus, over = {}) =>
    RmaStateMachine.statusAfterInspection(status, { isReQc: false, hasArrival: false, underInvestigation: false, ...over });

  it('RMA yang belum selesai diproses menjadi GRADED', () => {
    for (const status of ['RECEIVED', 'UNBOXED', 'UNDER_INSPECTION', 'GRADED'] as const) {
      expect(after(status)).toBe('GRADED');
    }
  });

  it('SETTLED terbuka lagi lewat kedatangan baru dan QC ulang', () => {
    expect(after('SETTLED', { hasArrival: true })).toBe('GRADED');
    expect(after('SETTLED', { isReQc: true })).toBe('GRADED');
  });

  it('SETTLED dan CANCELLED tetap final lewat jalur lain', () => {
    expect(() => after('SETTLED')).toThrow('sudah final');
    expect(() => after('SETTLED', { underInvestigation: true })).toThrow('sudah final');
    expect(() => after('CANCELLED', { hasArrival: true, isReQc: true })).toThrow('sudah final');
  });

  it('DISPOSITION_PENDING hanya mundur untuk QC ulang', () => {
    expect(after('DISPOSITION_PENDING', { isReQc: true })).toBe('GRADED');
    expect(after('DISPOSITION_PENDING', { hasArrival: true })).toBe('DISPOSITION_PENDING');
    expect(after('DISPOSITION_PENDING', { underInvestigation: true })).toBe('DISPOSITION_PENDING');
    expect(() => after('DISPOSITION_PENDING')).toThrow('Transisi ilegal');
  });
});
