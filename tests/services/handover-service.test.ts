import { describe, it, expect } from 'vitest';
import {
  createHandoverSchema,
  scannedItemSchema,
  detectRepeatShipmentContext,
} from '@/services/handover-service';

describe('HandoverService Unit Tests', () => {
  describe('scannedItemSchema', () => {
    it('harus valid jika rmaNumber dan trackingNumber diisi dengan koli >= 1', () => {
      const res = scannedItemSchema.safeParse({
        rmaNumber: 'RMA100103',
        trackingNumber: 'INX-JKT-88291',
        koliCount: 2,
      });
      expect(res.success).toBe(true);
    });

    it('harus default koliCount ke 1 jika tidak diisi', () => {
      const res = scannedItemSchema.safeParse({
        rmaNumber: 'RMA100103',
        trackingNumber: 'INX-JKT-88291',
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.koliCount).toBe(1);
      }
    });

    it('membatasi koli 1–99 bilangan bulat dengan pesan yang jelas', () => {
      const parse = (koliCount: number) =>
        scannedItemSchema.safeParse({ rmaNumber: 'RMA100103', trackingNumber: 'INX-JKT-88291', koliCount });
      expect(parse(99).success).toBe(true);
      for (const koli of [-1, 100, 1.5, 19928172635]) {
        expect(parse(koli).error?.issues[0].message).toBe('Koli harus 1–99.');
      }
    });

    it('harus menolak jika rmaNumber kosong', () => {
      const res = scannedItemSchema.safeParse({
        rmaNumber: '',
        trackingNumber: 'INX-JKT-88291',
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

    it('koli 0 hanya diterima bila box AWB-nya ada di manifest', () => {
      const parse = (...kolis: number[]) =>
        createHandoverSchema.safeParse({
          ...validData,
          scannedItems: kolis.map((koliCount, i) => ({ rmaNumber: `RMA${i}`, trackingNumber: 'JNE1', koliCount })),
        });
      expect(parse(1, 0, 0).success).toBe(true);
      expect(parse(0).error?.issues[0].message).toContain('Isi koli minimal 1');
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

    it('harus menerima shipmentType RETURN_FROM_SC dan RETURN_FROM_MP', () => {
      const resSc = scannedItemSchema.safeParse({
        rmaNumber: 'RMA100103',
        trackingNumber: 'JNE-SC-1',
        koliCount: 1,
        isSupplementary: true,
        shipmentType: 'RETURN_FROM_SC',
      });
      const resMp = scannedItemSchema.safeParse({
        rmaNumber: 'RMA100104',
        trackingNumber: 'JNE-MP-1',
        koliCount: 1,
        isSupplementary: true,
        shipmentType: 'RETURN_FROM_MP',
      });
      expect(resSc.success).toBe(true);
      expect(resMp.success).toBe(true);
    });
  });

  describe('detectRepeatShipmentContext', () => {
    const current = { id: 'i1', arrivalId: null, previousItemId: null, mergedIntoId: null, outboundReleasedAt: null };

    it('mendeteksi RETURN_FROM_SC dari tiket RL yang sudah selesai (Issue #89)', () => {
      const sent = { ...current, instructions: [{ type: 'RELOCATION' }, { type: 'SEND_TO_SERVICE_CENTER' }] };
      const suggest = (returnItems: Parameters<typeof detectRepeatShipmentContext>[0]['returnItems']) =>
        detectRepeatShipmentContext({ rmaNumber: 'RMA1', returnItems }).suggestedShipmentType;
      expect(suggest([sent])).toBe('RETURN_FROM_SC');
      // Barangnya sudah kembali dan belum keluar lagi.
      expect(suggest([sent, { ...current, id: 'i2', arrivalId: 's2', previousItemId: 'i1' }])).toBe('SUPPLEMENTARY');
    });

    it('mendeteksi RETURN_FROM_SC jika disposisi terakhir SEND_TO_SC', () => {
      const ctx = detectRepeatShipmentContext({
        rmaNumber: 'RMA100101',
        returnItems: [
          {
            ...current,
            dispositionActions: [
              { actionType: 'SEND_TO_SC', executedAt: '2026-11-30T10:00:00Z' },
            ],
            inspectionRecords: [],
          },
        ],
      });
      expect(ctx.suggestedShipmentType).toBe('RETURN_FROM_SC');
      expect(ctx.alertTitle).toContain('Service Center');
    });

    it('mendeteksi RETURN_FROM_MP jika action QC terakhir mengarah ke MP / Merchant', () => {
      const ctx = detectRepeatShipmentContext({
        rmaNumber: 'RMA100102',
        returnItems: [
          {
            ...current,
            dispositionActions: [],
            inspectionRecords: [
              {
                qcActionCode: 'RETURN_MP',
                qcActionLabel: 'Kirim ke MP',
                inspectedAt: '2026-11-30T10:00:00Z',
              },
            ],
          },
        ],
      });
      expect(ctx.suggestedShipmentType).toBe('RETURN_FROM_MP');
      expect(ctx.alertTitle).toContain('MP');
    });

    it('default ke SUPPLEMENTARY jika belum ada jejak keluar ke SC atau MP', () => {
      const ctx = detectRepeatShipmentContext({
        rmaNumber: 'RMA100103',
        returnItems: [
          {
            ...current,
            dispositionActions: [],
            inspectionRecords: [
              {
                qcActionCode: 'KEEP_WH',
                qcActionLabel: 'Kembali ke Gudang',
                inspectedAt: '2026-11-30T10:00:00Z',
              },
            ],
          },
        ],
      });
      expect(ctx.suggestedShipmentType).toBe('SUPPLEMENTARY');
    });
  });
});
