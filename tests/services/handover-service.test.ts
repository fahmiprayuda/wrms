import { describe, it, expect } from 'vitest';
import {
  createHandoverSchema,
  scannedItemSchema,
} from '@/services/handover-service';

describe('HandoverService Unit Tests', () => {
  describe('scannedItemSchema', () => {
    it('harus valid jika rmaNumber dan trackingNumber diisi dengan koli >= 1', () => {
      const res = scannedItemSchema.safeParse({
        rmaNumber: 'RMA100103',
        trackingNumber: 'BES-JKT-88291',
        koliCount: 2,
      });
      expect(res.success).toBe(true);
    });

    it('harus default koliCount ke 1 jika tidak diisi', () => {
      const res = scannedItemSchema.safeParse({
        rmaNumber: 'RMA100103',
        trackingNumber: 'BES-JKT-88291',
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.koliCount).toBe(1);
      }
    });

    it('harus menolak jika koliCount < 1', () => {
      const res = scannedItemSchema.safeParse({
        rmaNumber: 'RMA100103',
        trackingNumber: 'BES-JKT-88291',
        koliCount: 0,
      });
      expect(res.success).toBe(false);
    });

    it('harus menolak jika rmaNumber kosong', () => {
      const res = scannedItemSchema.safeParse({
        rmaNumber: '',
        trackingNumber: 'BES-JKT-88291',
      });
      expect(res.success).toBe(false);
    });
  });

  describe('createHandoverSchema', () => {
    const validData = {
      logisticsPartner: 'JNE Express',
      driverName: 'Pak Hendra',
      driverPhone: '08123456789',
      vehiclePlate: 'B 1234 ABC',
      scannedItems: [
        { rmaNumber: 'RMA100101', trackingNumber: 'JNE12345', koliCount: 1 },
        { rmaNumber: 'RMA100102', trackingNumber: 'JNE67890', koliCount: 2 },
      ],
    };

    it('harus valid dengan data serah terima lengkap', () => {
      const res = createHandoverSchema.safeParse(validData);
      expect(res.success).toBe(true);
    });

    it('harus menolak jika nama logistik kosong', () => {
      const res = createHandoverSchema.safeParse({
        ...validData,
        logisticsPartner: '',
      });
      expect(res.success).toBe(false);
    });

    it('harus menolak jika nama driver kurir kosong', () => {
      const res = createHandoverSchema.safeParse({
        ...validData,
        driverName: '',
      });
      expect(res.success).toBe(false);
    });

    it('harus menolak jika scannedItems kosong (tidak ada paket)', () => {
      const res = createHandoverSchema.safeParse({
        ...validData,
        scannedItems: [],
      });
      expect(res.success).toBe(false);
    });
  });
});
