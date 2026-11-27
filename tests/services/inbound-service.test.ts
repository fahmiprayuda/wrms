import { describe, it, expect } from 'vitest';
import {
  detectCourierFromAwb,
  createInboundPayloadSchema,
  handoverToQcSchema,
} from '@/services/inbound-service';

describe('InboundService Unit Tests', () => {
  describe('detectCourierFromAwb()', () => {
    it('harus mengenali Blibli Express Service (BES)', () => {
      expect(detectCourierFromAwb('BES-JKT-12345')).toBe('Blibli Express Service (BES)');
      expect(detectCourierFromAwb('BLI-RETURN-99')).toBe('Blibli Express Service (BES)');
    });

    it('harus mengenali JNE Express', () => {
      expect(detectCourierFromAwb('JNE123456789')).toBe('JNE Express');
      expect(detectCourierFromAwb('0123456789012345')).toBe('JNE Express'); // 16 digits
    });

    it('harus mengenali SiCepat', () => {
      expect(detectCourierFromAwb('004288192837')).toBe('SiCepat');
    });

    it('harus mengenali J&T Express', () => {
      expect(detectCourierFromAwb('JT-12345678')).toBe('J&T Express');
      expect(detectCourierFromAwb('JP-8829102')).toBe('J&T Express');
    });

    it('harus mengenali Anteraja', () => {
      expect(detectCourierFromAwb('100099887766')).toBe('Anteraja');
      expect(detectCourierFromAwb('ANT-JKT-992')).toBe('Anteraja');
    });

    it('harus fallback ke Lainnya untuk format yang belum dikenali', () => {
      expect(detectCourierFromAwb('UNKNOWN-COURIER-123')).toBe('Lainnya / Manual');
    });
  });

  describe('createInboundPayloadSchema', () => {
    const baseValid = {
      trackingNumber: 'BES-12345',
      courierName: 'Blibli Express Service',
      senderName: 'Budi Santoso',
      senderContact: '08123456789',
      sku: 'SKU-TEST-001',
      productName: 'Speaker Bluetooth Portable',
      quantity: 1,
    };

    it('harus valid untuk 1P tanpa merchantName', () => {
      const res = createInboundPayloadSchema.safeParse({
        ...baseValid,
        ownershipType: 'FIRST_PARTY',
      });
      expect(res.success).toBe(true);
    });

    it('harus valid untuk 3P DENGAN merchantName', () => {
      const res = createInboundPayloadSchema.safeParse({
        ...baseValid,
        ownershipType: 'MERCHANT',
        merchantName: 'Toko Elektronik Makmur',
      });
      expect(res.success).toBe(true);
    });

    it('harus MENOLAK 3P TANPA merchantName (Business Rule Check)', () => {
      const res = createInboundPayloadSchema.safeParse({
        ...baseValid,
        ownershipType: 'MERCHANT',
        merchantName: '',
      });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues.some((i) => i.path.includes('merchantName'))).toBe(true);
      }
    });

    it('harus MENOLAK FBB TANPA merchantName', () => {
      const res = createInboundPayloadSchema.safeParse({
        ...baseValid,
        ownershipType: 'FBB',
        merchantName: null,
      });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues.some((i) => i.path.includes('merchantName'))).toBe(true);
      }
    });

    it('harus valid untuk FBB DENGAN merchantName', () => {
      const res = createInboundPayloadSchema.safeParse({
        ...baseValid,
        ownershipType: 'FBB',
        merchantName: 'Official Store Anker',
      });
      expect(res.success).toBe(true);
    });

    it('harus menolak quantity <= 0', () => {
      const res = createInboundPayloadSchema.safeParse({
        ...baseValid,
        ownershipType: 'FIRST_PARTY',
        quantity: 0,
      });
      expect(res.success).toBe(false);
    });
  });

  describe('handoverToQcSchema', () => {
    it('harus valid jika minimal 1 orderId dipilih', () => {
      const res = handoverToQcSchema.safeParse({
        orderIds: ['ord-1', 'ord-2'],
      });
      expect(res.success).toBe(true);
    });

    it('harus menolak jika orderIds kosong', () => {
      const res = handoverToQcSchema.safeParse({
        orderIds: [],
      });
      expect(res.success).toBe(false);
    });
  });
});
