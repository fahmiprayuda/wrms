import { describe, expect, it } from 'vitest';
import { originLabel } from '@/lib/package-content';

describe('originLabel (Issue #139)', () => {
    const arrival = { shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2 };

    it('menyebut kedatangan dan isi paket, supaya charger tidak terbaca sebagai satu unit produk', () => {
        expect(originLabel({ packageContent: 'ACCESSORY', arrival })).toBe('Follow-up #2 · Kelengkapan');
        expect(originLabel({ packageContent: 'MAIN_PRODUCT', arrival: null })).toBe('Produk utama');
    });

    it('kosong untuk barang pertama dan barang yang datang lagi', () => {
        expect(originLabel({ packageContent: null, arrival: null })).toBeNull();
        expect(originLabel({ packageContent: null, arrival: { shipmentType: 'RETURN_FROM_MP', shipmentSeq: 2 } })).toBeNull();
    });
});
