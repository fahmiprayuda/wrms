import { describe, it, expect } from 'vitest';
import { handoverToQcSchema } from '@/services/inbound-service';

describe('InboundService Unit Tests', () => {
  describe('handoverToQcSchema', () => {
    it('harus valid jika minimal 1 orderId dipilih', () => {
      const res = handoverToQcSchema.safeParse({
        orderIds: ['ord-1', 'ord-2'],
        receivedByQcId: 'qc-1',
      });
      expect(res.success).toBe(true);
      expect(handoverToQcSchema.safeParse({ orderIds: ['ord-1'] }).success).toBe(false);
    });

    it('harus menolak jika orderIds kosong', () => {
      const res = handoverToQcSchema.safeParse({
        orderIds: [],
        receivedByQcId: 'qc-1',
      });
      expect(res.success).toBe(false);
    });
  });
});
