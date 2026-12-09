import { describe, it, expect } from 'vitest';
import { summarizePackerManifest } from '@/lib/packer-manifest';

describe('summarizePackerManifest', () => {
    it('belum ada yang diproses Packer -> WAITING', () => {
        const r = summarizePackerManifest({
            totalItems: 3,
            packerConfirmedAt: null,
            attachedItemCount: 3,
            receivedAttachedCount: 0,
        });
        expect(r).toEqual({ status: 'WAITING', totalItems: 3, receivedCount: 0, pendingCount: 3, returnedCount: 0 });
    });

    it('sebagian diterima, sisanya masih pending -> PARTIAL (manifest tetap terbuka)', () => {
        const r = summarizePackerManifest({
            totalItems: 4,
            packerConfirmedAt: null,
            attachedItemCount: 4,
            receivedAttachedCount: 1,
        });
        expect(r.status).toBe('PARTIAL');
        expect(r.receivedCount).toBe(1);
        expect(r.pendingCount).toBe(3);
        expect(r.returnedCount).toBe(0);
    });

    it('ada barang dikembalikan ke QC tapi masih ada pending -> PARTIAL', () => {
        const r = summarizePackerManifest({
            totalItems: 4,
            packerConfirmedAt: null,
            attachedItemCount: 3, // 1 sudah dilepas (dikembalikan ke QC)
            receivedAttachedCount: 1,
        });
        expect(r.status).toBe('PARTIAL');
        expect(r.returnedCount).toBe(1);
        expect(r.pendingCount).toBe(2);
    });

    it('semua diterima dan manifest ditutup -> CONFIRMED_FULL', () => {
        const r = summarizePackerManifest({
            totalItems: 3,
            packerConfirmedAt: new Date(),
            attachedItemCount: 3,
            receivedAttachedCount: 3,
        });
        expect(r.status).toBe('CONFIRMED_FULL');
        expect(r.pendingCount).toBe(0);
        expect(r.returnedCount).toBe(0);
    });

    it('manifest ditutup dengan sebagian dikembalikan ke QC -> CONFIRMED_WITH_RETURNS', () => {
        const r = summarizePackerManifest({
            totalItems: 5,
            packerConfirmedAt: '2026-12-09T10:00:00Z',
            attachedItemCount: 3,
            receivedAttachedCount: 3,
        });
        expect(r.status).toBe('CONFIRMED_WITH_RETURNS');
        expect(r.receivedCount).toBe(3);
        expect(r.returnedCount).toBe(2);
    });

    it('semua barang dikembalikan ke QC -> CONFIRMED_WITH_RETURNS, received 0', () => {
        const r = summarizePackerManifest({
            totalItems: 2,
            packerConfirmedAt: new Date(),
            attachedItemCount: 0,
            receivedAttachedCount: 0,
        });
        expect(r.status).toBe('CONFIRMED_WITH_RETURNS');
        expect(r.receivedCount).toBe(0);
        expect(r.returnedCount).toBe(2);
    });

    it('tidak pernah menghasilkan nilai negatif/melebihi total pada data tidak konsisten', () => {
        const r = summarizePackerManifest({
            totalItems: 2,
            packerConfirmedAt: new Date(),
            attachedItemCount: 5,
            receivedAttachedCount: 9,
        });
        expect(r.receivedCount).toBe(2);
        expect(r.pendingCount).toBe(0);
        expect(r.returnedCount).toBe(0);
        expect(r.status).toBe('CONFIRMED_FULL');
    });
});
