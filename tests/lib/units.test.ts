import { describe, it, expect } from 'vitest';
import { pcsGap, qtyText, totalPcs, totalUnits } from '@/lib/units';

describe('totalUnits', () => {
    it('menjumlahkan quantity, bukan menghitung baris', () => {
        expect(totalUnits([{ quantity: 2 }])).toBe(2);
        expect(totalUnits([{ quantity: 2 }, { quantity: 3 }])).toBe(5);
    });

    it('bernilai 0 bila tidak ada barang', () => {
        expect(totalUnits([])).toBe(0);
    });
});

describe('isi per qty (Issue #115)', () => {
    const count = (quantity: number, pcsPerQty: number | null, physicalPcs: number | null) => ({ quantity, pcsPerQty, physicalPcs });

    it('membandingkan pcs fisik dengan qty fisik kali isi per qty', () => {
        expect([count(1, 12, 6), count(2, 12, 18), count(1, 12, 12), count(1, 12, 14)].map(pcsGap)).toEqual([-6, -6, 0, 2]);
        expect(pcsGap(count(3, null, null))).toBe(0);
    });

    it('menulis qty dan isinya, atau qty saja bila isinya tidak dicatat', () => {
        expect(qtyText(count(1, 12, 6))).toBe('1 qty (6/12 pcs)');
        expect(qtyText(count(2, 12, 18))).toBe('2 qty (18/24 pcs)');
        expect(qtyText(count(1, null, null))).toBe('1 qty');
    });

    it('total pcs hanya dari barang yang isinya dicatat', () => {
        expect(totalPcs([{ physicalPcs: 6 }, { physicalPcs: null }, { physicalPcs: 12 }])).toBe(18);
        expect(totalPcs([{ physicalPcs: null }])).toBeNull();
        expect(totalPcs([])).toBeNull();
    });
});
