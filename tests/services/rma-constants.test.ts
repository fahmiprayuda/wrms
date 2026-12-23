import { wibDateStamp } from '@/lib/wib';
import { describe, it, expect } from 'vitest';
import {
  generateRmaNumber,
  BIN_TYPE_PREFIXES,
  SHIP_OUT_DISPOSITION_TYPES,
  isShipOutDisposition,
  generatePackageCode,
  generateHandoverManifestNumber,
} from '@/constants/rma';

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
      const today = wibDateStamp();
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
        'OUTBOUND_STAGING',
      ];
      expectedTypes.forEach((type) => {
        expect(BIN_TYPE_PREFIXES[type]).toBeDefined();
        expect(BIN_TYPE_PREFIXES[type].length).toBe(2); // all prefixes 2 chars
      });
    });
  });

  describe('isShipOutDisposition()', () => {
    it('harus true untuk RETURN_TO_MERCHANT dan RETURN_TO_CUSTOMER', () => {
      expect(isShipOutDisposition('RETURN_TO_MERCHANT')).toBe(true);
      expect(isShipOutDisposition('RETURN_TO_CUSTOMER')).toBe(true);
    });

    it('harus false untuk disposisi storage (RESTOCK/CLEARANCE_SALE/QUARANTINE/SCRAP)', () => {
      expect(isShipOutDisposition('RESTOCK')).toBe(false);
      expect(isShipOutDisposition('CLEARANCE_SALE')).toBe(false);
      expect(isShipOutDisposition('QUARANTINE')).toBe(false);
      expect(isShipOutDisposition('SCRAP')).toBe(false);
    });

    it('SHIP_OUT_DISPOSITION_TYPES harus berisi persis 2 tipe', () => {
      expect(SHIP_OUT_DISPOSITION_TYPES).toHaveLength(2);
    });
  });

  describe('generatePackageCode()', () => {
    it('harus menghasilkan format PKG-XXXXXXXX (8 karakter alfanumerik uppercase)', () => {
      const code = generatePackageCode();
      expect(code).toMatch(/^PKG-[A-Z0-9]{8}$/);
    });

    it('harus menghasilkan kode yang berbeda setiap kali dipanggil', () => {
      const codes = new Set(Array.from({ length: 20 }, () => generatePackageCode()));
      expect(codes.size).toBeGreaterThan(1);
    });
  });

  describe('generateHandoverManifestNumber()', () => {
    it('harus menghasilkan format {PREFIX}-MNF-YYYYMMDD-XXXX', () => {
      const num = generateHandoverManifestNumber('PCK', 0);
      expect(num).toMatch(/^PCK-MNF-\d{8}-0001$/);
    });

    it('harus increment sequence dari countToday', () => {
      expect(generateHandoverManifestNumber('OTB', 4)).toContain('-0005');
    });
  });
});
