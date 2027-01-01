import { Prisma, type ReturnOrder } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { firstArrivalOf } from '@/lib/first-arrival';

const receivedAt = new Date('2026-12-01T01:00:00Z');
const handoverAt = new Date('2026-12-01T02:00:00Z');
const order = (extra: Partial<ReturnOrder> = {}) =>
    ({ id: 'o1', trackingNumber: 'AWB-1', courierName: 'JNE', koliCount: 2, receivedAt, handoverAt, ...extra }) as ReturnOrder;

describe('firstArrivalOf (Issue #137)', () => {
    it('menyalin semua data penerimaan, QC, dan SC yang dicatat di RMA-nya', () => {
        // `notes` di RMA adalah klaim customer, bukan catatan kedatangannya.
        const own = ['id', 'createdAt', 'updatedAt', 'notes'];
        const shared = Object.keys(Prisma.ReturnOrderScalarFieldEnum).filter(
            (field) => field in Prisma.ReturnShipmentScalarFieldEnum && !own.includes(field)
        );
        const filled = Object.fromEntries(shared.map((field) => [field, `isi ${field}`]));
        expect(shared).toContain('warehouseHandoverManifestId');
        expect(firstArrivalOf(order(filled as Partial<ReturnOrder>))).toEqual({ ...filled, returnOrderId: 'o1' });
    });

    it('tanpa nomor urut dan jenis, jadi tercatat sebagai paket utama nomor 1', () => {
        const arrival = firstArrivalOf(order());
        expect(arrival).not.toHaveProperty('shipmentSeq');
        expect(arrival).not.toHaveProperty('shipmentType');
    });

    it('memakai waktu RMA dicatat bila waktu serah terimanya kosong', () => {
        expect(firstArrivalOf(order()).handoverAt).toBe(handoverAt);
        expect(firstArrivalOf(order({ handoverAt: null })).handoverAt).toBe(receivedAt);
    });
});
