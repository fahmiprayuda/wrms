import { describe, it, expect } from 'vitest';
import {
  loginSchema,
  createReturnOrderSchema,
  createReturnItemSchema,
  createInspectionSchema,
} from '@/lib/validators/schemas';

describe('Zod Validators', () => {
  // ─── Login Schema ───
  describe('loginSchema', () => {
    it('valid input harus lolos', () => {
      const result = loginSchema.safeParse({ email: 'fahmi@wrms.id', password: 'Secret123' });
      expect(result.success).toBe(true);
    });

    it('email kosong harus ditolak', () => {
      const result = loginSchema.safeParse({ email: '', password: 'Secret123' });
      expect(result.success).toBe(false);
    });

    it('email format salah harus ditolak', () => {
      const result = loginSchema.safeParse({ email: 'bukan-email', password: 'Secret123' });
      expect(result.success).toBe(false);
    });

    it('password kurang dari 6 karakter harus ditolak', () => {
      const result = loginSchema.safeParse({ email: 'fahmi@wrms.id', password: '12345' });
      expect(result.success).toBe(false);
    });
  });

  // ─── Return Order Schema ───
  describe('createReturnOrderSchema', () => {
    const validData = {
      trackingNumber: 'JNE-123456789',
      courierName: 'JNE',
      senderName: 'Budi Santoso',
    };

    it('valid minimal input harus lolos', () => {
      const result = createReturnOrderSchema.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('valid full input (dengan optional fields) harus lolos', () => {
      const result = createReturnOrderSchema.safeParse({
        ...validData,
        senderContact: '08123456789',
        notes: 'Paket sudah dibuka buyer.',
      });
      expect(result.success).toBe(true);
    });

    it('trackingNumber kosong harus ditolak', () => {
      const result = createReturnOrderSchema.safeParse({ ...validData, trackingNumber: '' });
      expect(result.success).toBe(false);
    });

    it('courierName kosong harus ditolak', () => {
      const result = createReturnOrderSchema.safeParse({ ...validData, courierName: '' });
      expect(result.success).toBe(false);
    });

    it('senderName kosong harus ditolak', () => {
      const result = createReturnOrderSchema.safeParse({ ...validData, senderName: '' });
      expect(result.success).toBe(false);
    });

    it('notes lebih dari 500 karakter harus ditolak', () => {
      const result = createReturnOrderSchema.safeParse({
        ...validData,
        notes: 'x'.repeat(501),
      });
      expect(result.success).toBe(false);
    });
  });

  // ─── Return Item Schema ───
  describe('createReturnItemSchema', () => {
    const valid1P = {
      sku: 'SKU-LAPTOP-001',
      productName: 'Laptop Asus ROG',
      quantity: 1,
      ownershipType: 'FIRST_PARTY' as const,
    };

    const valid3P = {
      sku: 'SKU-KEYBOARD-002',
      productName: 'Mechanical Keyboard',
      quantity: 2,
      ownershipType: 'MERCHANT' as const,
      merchantName: 'Toko Jaya Abadi',
    };

    it('valid 1P item (tanpa merchantName) harus lolos', () => {
      const result = createReturnItemSchema.safeParse(valid1P);
      expect(result.success).toBe(true);
    });

    it('valid 3P item (dengan merchantName) harus lolos', () => {
      const result = createReturnItemSchema.safeParse(valid3P);
      expect(result.success).toBe(true);
    });

    it('3P tanpa merchantName harus DITOLAK (business rule!)', () => {
      const result = createReturnItemSchema.safeParse({
        ...valid3P,
        merchantName: null,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        const merchantError = result.error.issues.find((i) => i.path.includes('merchantName'));
        expect(merchantError).toBeDefined();
      }
    });

    it('FBB tanpa merchantName harus DITOLAK', () => {
      const result = createReturnItemSchema.safeParse({
        sku: 'SKU-MOUSE-003',
        productName: 'Mouse Wireless',
        quantity: 1,
        ownershipType: 'FBB',
        merchantName: '',
      });
      expect(result.success).toBe(false);
    });

    it('SKU dengan karakter aneh harus ditolak', () => {
      const result = createReturnItemSchema.safeParse({
        ...valid1P,
        sku: 'SKU LAPTOP!! @#$',
      });
      expect(result.success).toBe(false);
    });

    it('quantity 0 harus ditolak', () => {
      const result = createReturnItemSchema.safeParse({ ...valid1P, quantity: 0 });
      expect(result.success).toBe(false);
    });

    it('quantity negatif harus ditolak', () => {
      const result = createReturnItemSchema.safeParse({ ...valid1P, quantity: -5 });
      expect(result.success).toBe(false);
    });

    it('quantity desimal harus ditolak', () => {
      const result = createReturnItemSchema.safeParse({ ...valid1P, quantity: 2.5 });
      expect(result.success).toBe(false);
    });
  });

  // ─── Inspection Schema ───
  describe('createInspectionSchema', () => {
    const validInspection = {
      returnItemId: 'clxyz123abc',
      grade: 'GRADE_A' as const,
      physicalCondition: 'Kondisi mulus, segel utuh.',
      sealIntact: true,
      matchesDescription: true,
    };

    it('valid minimal inspection harus lolos', () => {
      const result = createInspectionSchema.safeParse(validInspection);
      expect(result.success).toBe(true);
    });

    it('valid full inspection (dengan foto & notes) harus lolos', () => {
      const result = createInspectionSchema.safeParse({
        ...validInspection,
        photoUrls: ['https://cdn.wrms.id/photo1.jpg', 'https://cdn.wrms.id/photo2.jpg'],
        notes: 'Barang OK.',
      });
      expect(result.success).toBe(true);
    });

    it('grade invalid harus ditolak', () => {
      const result = createInspectionSchema.safeParse({
        ...validInspection,
        grade: 'GRADE_Z',
      });
      expect(result.success).toBe(false);
    });

    it('physicalCondition kosong harus ditolak', () => {
      const result = createInspectionSchema.safeParse({
        ...validInspection,
        physicalCondition: '',
      });
      expect(result.success).toBe(false);
    });

    it('photoUrls dengan format URL invalid harus ditolak', () => {
      const result = createInspectionSchema.safeParse({
        ...validInspection,
        photoUrls: ['bukan-url-valid'],
      });
      expect(result.success).toBe(false);
    });

    it('lebih dari 10 foto harus ditolak', () => {
      const result = createInspectionSchema.safeParse({
        ...validInspection,
        photoUrls: Array.from({ length: 11 }, (_, i) => `https://cdn.wrms.id/photo${i}.jpg`),
      });
      expect(result.success).toBe(false);
    });
  });
});
