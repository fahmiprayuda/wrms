import { describe, expect, it } from 'vitest';
import { comebackItems, releasedItems } from '@/lib/comeback';

const at = (day: number) => new Date(Date.UTC(2027, 0, day));
const item = (id: string, releasedDay: number | null, type?: string, over: { arrivalId?: string | null; previousItemId?: string | null } = {}) => ({
    id, arrivalId: null, previousItemId: null, outboundReleasedAt: releasedDay === null ? null : at(releasedDay),
    instructions: type ? [{ type: 'RELOCATION' }, { type }] : [], ...over,
});
const ids = (items: { id: string }[]) => items.map((i) => i.id);

describe('barang yang kembali ke gudang (Issue #139)', () => {
    const toServiceCenter = item('utama', 5, 'SEND_TO_SERVICE_CENTER');
    const toCustomer = item('charger', 6, 'SEND_TO_CUSTOMER', { arrivalId: 's2' });

    it('hanya barang yang sudah keluar dan belum kembali, yang terakhir keluar lebih dulu', () => {
        expect(ids(releasedItems([toServiceCenter, toCustomer, item('di-rak', null)]))).toEqual(['charger', 'utama']);
        expect(ids(releasedItems([toServiceCenter, item('kembali', null, undefined, { previousItemId: 'utama' })]))).toEqual([]);
    });

    it('memilih barang yang tujuan kirimnya cocok dengan jenis kedatangannya', () => {
        const items = [toServiceCenter, toCustomer];
        expect(ids(comebackItems(items, 'RETURN_FROM_SC'))).toEqual(['utama']);
        expect(ids(comebackItems(items, 'RETURN_FROM_MP'))).toEqual(['charger']);
    });

    it('tanpa tiket yang cocok, yang terakhir keluar yang dianggap kembali', () => {
        expect(ids(comebackItems([toCustomer, item('lain', 7, 'SEND_TO_MERCHANT', { arrivalId: 's3' })], 'RETURN_FROM_SC'))).toEqual(['lain']);
        expect(comebackItems([item('di-rak', null)], 'RETURN_FROM_MP')).toEqual([]);
    });

    it('beberapa SKU dari satu kedatangan (data lama) kembali bersama', () => {
        expect(ids(comebackItems([item('a', 5), item('b', 5), toCustomer], 'EXCHANGE_REPLACEMENT'))).toEqual(['charger']);
        expect(ids(comebackItems([item('a', 7), item('b', 5), toCustomer], 'RETURN_FROM_MP')).sort()).toEqual(['a', 'b']);
    });
});
