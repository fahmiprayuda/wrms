import { describe, it, expect } from 'vitest';
import { createOutboundHandoverSchema } from '@/services/outbound-handover-service';

describe('Outbound Handover Service Module Unit Tests', () => {
    describe('createOutboundHandoverSchema (Zod Validation)', () => {
        const validPayload = {
            receivedByOutboundId: 'user-outbound-001',
            notes: 'Box siap kirim sore ini',
            returnItemIds: ['item-001', 'item-002'],
        };

        it('harus lolos validasi untuk payload lengkap', () => {
            const res = createOutboundHandoverSchema.safeParse(validPayload);
            expect(res.success).toBe(true);
        });

        it('harus menolak jika receivedByOutboundId kosong', () => {
            const res = createOutboundHandoverSchema.safeParse({
                ...validPayload,
                receivedByOutboundId: '',
            });
            expect(res.success).toBe(false);
        });

        it('harus menolak jika returnItemIds kosong (minimal 1 barang)', () => {
            const res = createOutboundHandoverSchema.safeParse({ ...validPayload, returnItemIds: [] });
            expect(res.success).toBe(false);
        });

        it('notes bersifat opsional, default ke string kosong', () => {
            const withoutNotes = { ...validPayload, notes: undefined };
            const res = createOutboundHandoverSchema.safeParse(withoutNotes);
            expect(res.success).toBe(true);
            if (res.success) {
                expect(res.data.notes).toBe('');
            }
        });
    });
});
