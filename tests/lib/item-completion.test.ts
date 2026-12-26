import { describe, it, expect } from 'vitest';
import { completeItemDataSchema, itemCompletionBlock } from '@/lib/item-completion';

const item = { sku: ' SKU-1 ', productName: 'Kipas', quantity: 2, merchantName: '' };
const parse = (tradeType: string, patch = {}) =>
    completeItemDataSchema.safeParse({ returnOrderId: 'o1', tradeType, items: [{ ...item, ...patch }] });

describe('completeItemDataSchema', () => {
    it('menurunkan kepemilikan dari tipe trade', () => {
        expect(parse('TD', { merchantName: 'Sisa Isian' }).data?.items[0]).toEqual({
            sku: 'SKU-1', productName: 'Kipas', quantity: 2, tradeType: 'TD', ownershipType: 'FIRST_PARTY', merchantName: null,
        });
        expect(parse('TC', { merchantName: 'Toko A' }).data?.items[0]).toMatchObject({ ownershipType: 'FBB', merchantName: 'Toko A' });
        expect(parse('CC', { merchantName: 'Toko A' }).data?.items[0]).toMatchObject({ ownershipType: 'MERCHANT' });
    });

    it('menolak data yang belum lengkap', () => {
        expect(parse('').success).toBe(false);
        expect(parse('TC', { merchantName: '  ' }).success).toBe(false);
        expect(parse('TD', { sku: ' ' }).success).toBe(false);
        expect(parse('TD', { productName: '' }).success).toBe(false);
        for (const quantity of [0, 1.5, NaN]) expect(parse('TD', { quantity }).success).toBe(false);
        expect(completeItemDataSchema.safeParse({ returnOrderId: 'o1', tradeType: 'TD', items: [] }).success).toBe(false);
        expect(completeItemDataSchema.safeParse({ returnOrderId: 'o1', tradeType: 'TD', items: [item, item] }).success).toBe(false);
    });
});

describe('itemCompletionBlock', () => {
    const order = { rmaNumber: 'RMA1', status: 'UNDER_INSPECTION', qcReceivedAt: new Date(), itemCount: 0 };
    it('hanya boleh setelah diterima QC dan selama datanya belum ada', () => {
        expect(itemCompletionBlock(order)).toBeNull();
        expect(itemCompletionBlock({ ...order, qcReceivedAt: null })).toContain('belum diterima QC');
        expect(itemCompletionBlock({ ...order, itemCount: 1 })).toContain('sudah lengkap');
        expect(itemCompletionBlock({ ...order, status: 'CANCELLED' })).toContain('dibatalkan');
        expect(itemCompletionBlock({ ...order, packageCase: 'OPEN' })).toContain('diinvestigasi');
        expect(itemCompletionBlock({ ...order, masterSkuCount: 1 })).toBeNull();
        expect(itemCompletionBlock({ ...order, masterSkuCount: 2 })).toContain('2 SKU');
    });
});
