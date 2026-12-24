import { describe, it, expect } from 'vitest';
import {
    createPackerHandoverSchema,
    recordPackingSchema,
    processPackerReceiptSchema,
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
            const withoutNotes = { ...validPayload, notes: undefined };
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
                weightKg: '1.25',
            });
            expect(res.success).toBe(true);
        });

        it('harus menolak box tanpa berat atau berat nol', () => {
            expect(recordPackingSchema.safeParse({ returnItemIds: ['item-001'] }).success).toBe(false);
            expect(recordPackingSchema.safeParse({ returnItemIds: ['item-001'], weightKg: 0 }).success).toBe(false);
        });

        it('harus menolak jika returnItemIds kosong', () => {
            const res = recordPackingSchema.safeParse({ returnItemIds: [] });
            expect(res.success).toBe(false);
        });
    });
    describe('processPackerReceiptSchema (Zod Validation)', () => {
        it('menerima penerimaan parsial: sebagian barang diterima', () => {
            const r = processPackerReceiptSchema.safeParse({ manifestId: 'm1', receiveItemIds: ['a'] });
            expect(r.success).toBe(true);
            if (r.success) expect(r.data.returnToQcItemIds).toEqual([]);
        });

        it('menerima aksi "fisik tidak diterima, kembalikan ke QC" beserta catatan', () => {
            const r = processPackerReceiptSchema.safeParse({
                manifestId: 'm1',
                returnToQcItemIds: ['b'],
                returnNotes: 'Barang tidak ada di troli',
            });
            expect(r.success).toBe(true);
        });

        it('menerima kombinasi terima + kembalikan dalam satu aksi', () => {
            const r = processPackerReceiptSchema.safeParse({
                manifestId: 'm1',
                receiveItemIds: ['a'],
                returnToQcItemIds: ['b'],
                returnNotes: 'Barang b tidak ada di troli',
            });
            expect(r.success).toBe(true);
        });

        it('menolak aksi kembalikan ke QC tanpa catatan (catatan jadi bahan investigasi)', () => {
            const noNote = processPackerReceiptSchema.safeParse({ manifestId: 'm1', returnToQcItemIds: ['b'] });
            expect(noNote.success).toBe(false);
            const shortNote = processPackerReceiptSchema.safeParse({
                manifestId: 'm1',
                returnToQcItemIds: ['b'],
                returnNotes: 'tdk',
            });
            expect(shortNote.success).toBe(false);
        });

        it('menolak payload tanpa barang sama sekali', () => {
            expect(processPackerReceiptSchema.safeParse({ manifestId: 'm1' }).success).toBe(false);
            expect(
                processPackerReceiptSchema.safeParse({ manifestId: 'm1', receiveItemIds: [], returnToQcItemIds: [] })
                    .success
            ).toBe(false);
        });

        it('menolak barang yang sama dipilih diterima sekaligus dikembalikan ke QC', () => {
            const r = processPackerReceiptSchema.safeParse({
                manifestId: 'm1',
                receiveItemIds: ['a'],
                returnToQcItemIds: ['a'],
            });
            expect(r.success).toBe(false);
        });

        it('menolak manifestId kosong dan catatan > 500 karakter', () => {
            expect(processPackerReceiptSchema.safeParse({ manifestId: '', receiveItemIds: ['a'] }).success).toBe(false);
            expect(
                processPackerReceiptSchema.safeParse({
                    manifestId: 'm1',
                    returnToQcItemIds: ['a'],
                    returnNotes: 'x'.repeat(501),
                }).success
            ).toBe(false);
        });
    });
});
