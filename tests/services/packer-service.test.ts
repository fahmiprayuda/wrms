import { describe, it, expect } from 'vitest';
import {
    createPackerHandoverSchema,
    recordPackingSchema,
    confirmPackerReceiptSchema,
} from '@/services/packer-service';

describe('Packer Service Module Unit Tests', () => {
    describe('createPackerHandoverSchema (Zod Validation)', () => {
        const validPayload = {
            receivedByPackerId: 'user-packer-001',
            notes: 'Serah terima batch sore',
            returnItemIds: ['item-001', 'item-002'],
        };

        it('harus lolos validasi untuk payload lengkap', () => {
            const res = createPackerHandoverSchema.safeParse(validPayload);
            expect(res.success).toBe(true);
        });

        it('harus menolak jika receivedByPackerId kosong', () => {
            const res = createPackerHandoverSchema.safeParse({ ...validPayload, receivedByPackerId: '' });
            expect(res.success).toBe(false);
        });

        it('harus menolak jika returnItemIds kosong (minimal 1 barang)', () => {
            const res = createPackerHandoverSchema.safeParse({ ...validPayload, returnItemIds: [] });
            expect(res.success).toBe(false);
        });

        it('notes bersifat opsional, default ke string kosong', () => {
            const { notes, ...withoutNotes } = validPayload;
            const res = createPackerHandoverSchema.safeParse(withoutNotes);
            expect(res.success).toBe(true);
            if (res.success) {
                expect(res.data.notes).toBe('');
            }
        });
    });

    describe('recordPackingSchema (Zod Validation)', () => {
        it('harus lolos validasi untuk beberapa item dalam 1 box', () => {
            const res = recordPackingSchema.safeParse({
                returnItemIds: ['item-001', 'item-002', 'item-003'],
            });
            expect(res.success).toBe(true);
        });

        it('harus menolak jika returnItemIds kosong', () => {
            const res = recordPackingSchema.safeParse({ returnItemIds: [] });
            expect(res.success).toBe(false);
        });
    });
    describe('confirmPackerReceiptSchema (Zod Validation)', () => {
        it('menerima manifestId + daftar barang yang diterima fisik', () => {
            const r = confirmPackerReceiptSchema.safeParse({ manifestId: 'm1', receivedItemIds: ['a', 'b'] });
            expect(r.success).toBe(true);
        });

        it('menerima receivedItemIds kosong (semua barang shortage)', () => {
            const r = confirmPackerReceiptSchema.safeParse({ manifestId: 'm1', receivedItemIds: [] });
            expect(r.success).toBe(true);
        });

        it('menolak payload lama tanpa receivedItemIds (konfirmasi buta tanpa cek fisik)', () => {
            const r = confirmPackerReceiptSchema.safeParse({ manifestId: 'm1' });
            expect(r.success).toBe(false);
        });

        it('menolak manifestId kosong', () => {
            const r = confirmPackerReceiptSchema.safeParse({ manifestId: '', receivedItemIds: [] });
            expect(r.success).toBe(false);
        });
    });
});
