import { describe, it, expect } from 'vitest';
import { generateRmaNumber, BIN_TYPE_PREFIXES } from '@/constants/rma';

describe('RMA Constants & Utilities', () => {
  describe('generateRmaNumber()', () => {
    it('harus menghasilkan format RMA-YYYYMMDD-XXXXX', () => {
      const rma = generateRmaNumber(42);
      expect(rma).toMatch(/^RMA-\d{8}-\d{5}$/);
    });

    it('sequence 1 harus di-pad jadi 00001', () => {
      const rma = generateRmaNumber(1);
      expect(rma).toContain('-00001');
    });

    it('sequence 99999 harus tetap 5 digit', () => {
      const rma = generateRmaNumber(99999);
      expect(rma).toContain('-99999');
    });

    it('sequence 100000 harus tetap bisa di-generate (6 digit)', () => {
      const rma = generateRmaNumber(100000);
      // padStart(5) won't truncate, so it'll be 100000 (6 digits) — acceptable overflow
      expect(rma).toContain('-100000');
    });

    it('harus mengandung tanggal hari ini', () => {
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const rma = generateRmaNumber(1);
      expect(rma).toContain(today);
    });
  });

  describe('BIN_TYPE_PREFIXES', () => {
    it('harus punya mapping untuk semua bin types', () => {
      const expectedTypes = [
        'INBOUND_STAGING',
        'QC_AREA',
        'RESTOCK',
        'CLEARANCE',
        'QUARANTINE',
        'SCRAP',
        'MERCHANT_RETURN',
      ];
      expectedTypes.forEach((type) => {
        expect(BIN_TYPE_PREFIXES[type]).toBeDefined();
        expect(BIN_TYPE_PREFIXES[type].length).toBe(2); // all prefixes 2 chars
      });
    });
  });
});
