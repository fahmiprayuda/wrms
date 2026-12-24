import { describe, it, expect } from 'vitest';
import { isWaitingPutaway, putawaySchema, resolveStorageDisposition, suggestBins, type PutawayState } from '@/lib/putaway';

const at = (h: number) => new Date(Date.UTC(2026, 11, 24, h));

describe('resolveStorageDisposition', () => {
    it('memetakan action QC ke disposisi', () => {
        expect(resolveStorageDisposition('RETURN_TO_WH')).toBe('RESTOCK');
        expect(resolveStorageDisposition('SEND_TO_SC')).toBe('QUARANTINE');
        expect(resolveStorageDisposition('CLAIM_LOGISTICS')).toBe('QUARANTINE');
        expect(resolveStorageDisposition(' destroy_scrap ')).toBe('SCRAP');
    });

    it('menyerahkan ke SC bila action kosong, buatan sendiri, atau ship-out', () => {
        for (const code of [null, '', 'ACTION_BARU', 'constructor', 'RETURN_TO_MP']) {
            expect(resolveStorageDisposition(code)).toBeNull();
        }
    });
});

describe('suggestBins', () => {
    const bins = [
        { id: 'qr', binType: 'QUARANTINE', capacity: 50, currentOccupancy: 0 },
        { id: 'log1', binType: 'KEEP_LOG', capacity: 5, currentOccupancy: 2 },
        { id: 'log2', binType: 'KEEP_LOG', capacity: 5, currentOccupancy: 0 },
    ];
    const item = (id: string, quantity: number, binType: string | null = 'KEEP_LOG') => ({ id, quantity, binType });

    it('mengikuti tipe storage dan membagi ke bin berikutnya saat penuh', () => {
        expect(suggestBins([item('a', 2), item('b', 2), item('c', 1)], bins)).toEqual({ a: 'log1', b: 'log2', c: 'log1' });
    });

    it('tidak menyarankan bin lain bila tidak muat atau tanpa tipe', () => {
        expect(suggestBins([item('a', 6), item('b', 1, null)], bins)).toEqual({ a: '', b: '' });
    });
});

describe('isWaitingPutaway', () => {
    const item: PutawayState = {
        packingStatus: 'NOT_APPLICABLE',
        outboundReleasedAt: null,
        currentBin: null,
        dispositionActions: [],
        inspectionRecords: [{ shipment: { warehouseReceivedAt: at(2) } }],
        returnOrder: { warehouseReceivedAt: at(2) },
        activeReQc: false,
        blocked: false,
    };
    const rack = { binType: 'KEEP_LOG' };

    it('menunggu putaway setelah diterima SC, termasuk bila masih tercatat di staging', () => {
        expect(isWaitingPutaway(item)).toBe(true);
        expect(isWaitingPutaway({ ...item, currentBin: { binType: 'INBOUND_STAGING' } })).toBe(true);
    });

    it('kedatangan yang belum diterima tidak ikut walaupun kedatangan sebelumnya sudah', () => {
        expect(isWaitingPutaway({ ...item, inspectionRecords: [{ shipment: { warehouseReceivedAt: null } }] })).toBe(false);
    });

    it('memakai waktu terima RMA untuk data lama tanpa kedatangan', () => {
        expect(isWaitingPutaway({ ...item, inspectionRecords: [{ shipment: null }] })).toBe(true);
    });

    it('barang di rak hanya antre lagi bila diterima ulang setelah disimpan', () => {
        const stored = { ...item, currentBin: rack };
        expect(isWaitingPutaway({ ...stored, dispositionActions: [{ executedAt: at(3) }] })).toBe(false);
        expect(isWaitingPutaway({ ...stored, dispositionActions: [{ executedAt: at(1) }] })).toBe(true);
    });

    it('melewatkan ship-out, sudah keluar, QC ulang, dan investigasi', () => {
        expect(isWaitingPutaway({ ...item, packingStatus: 'PENDING_PACKING' })).toBe(false);
        expect(isWaitingPutaway({ ...item, outboundReleasedAt: at(3) })).toBe(false);
        expect(isWaitingPutaway({ ...item, activeReQc: true })).toBe(false);
        expect(isWaitingPutaway({ ...item, blocked: true })).toBe(false);
    });
});

describe('putawaySchema', () => {
    const row = { returnItemId: 'i1', destinationBinId: 'b1' };
    it('menolak daftar kosong, barang ganda, dan disposisi ship-out', () => {
        expect(putawaySchema.safeParse({ items: [row] }).success).toBe(true);
        expect(putawaySchema.safeParse({ items: [] }).success).toBe(false);
        expect(putawaySchema.safeParse({ items: [row, row] }).success).toBe(false);
        expect(putawaySchema.safeParse({ items: [{ ...row, actionType: 'RETURN_TO_CUSTOMER' }] }).success).toBe(false);
    });
});
