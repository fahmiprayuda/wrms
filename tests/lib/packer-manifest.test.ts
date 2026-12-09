import { describe, it, expect } from 'vitest';
import { summarizePackerManifest } from '@/lib/packer-manifest';

describe('summarizePackerManifest', () => {
    it('manifest belum divalidasi Packer -> WAITING, belum ada received/shortage', () => {
        const r = summarizePackerManifest({ totalItems: 3, packerConfirmedAt: null, attachedItemCount: 3 });
        expect(r).toEqual({ status: 'WAITING', totalItems: 3, receivedCount: 0, shortageCount: 0 });
    });

    it('semua barang diterima -> CONFIRMED_FULL', () => {
        const r = summarizePackerManifest({ totalItems: 3, packerConfirmedAt: new Date(), attachedItemCount: 3 });
        expect(r.status).toBe('CONFIRMED_FULL');
        expect(r.receivedCount).toBe(3);
        expect(r.shortageCount).toBe(0);
    });

    it('sebagian tidak diterima (dilepas dari manifest) -> CONFIRMED_SHORTAGE', () => {
        const r = summarizePackerManifest({ totalItems: 5, packerConfirmedAt: '2026-12-09T10:00:00Z', attachedItemCount: 3 });
        expect(r.status).toBe('CONFIRMED_SHORTAGE');
        expect(r.receivedCount).toBe(3);
        expect(r.shortageCount).toBe(2);
    });

    it('semua barang shortage -> receivedCount 0, shortage = total', () => {
        const r = summarizePackerManifest({ totalItems: 2, packerConfirmedAt: new Date(), attachedItemCount: 0 });
        expect(r.status).toBe('CONFIRMED_SHORTAGE');
        expect(r.receivedCount).toBe(0);
        expect(r.shortageCount).toBe(2);
    });

    it('tidak pernah menghasilkan nilai negatif bila data tertaut lebih besar dari total', () => {
        const r = summarizePackerManifest({ totalItems: 2, packerConfirmedAt: new Date(), attachedItemCount: 5 });
        expect(r.receivedCount).toBe(2);
        expect(r.shortageCount).toBe(0);
        expect(r.status).toBe('CONFIRMED_FULL');
    });
});
