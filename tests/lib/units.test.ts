import { describe, it, expect } from 'vitest';
import { totalUnits } from '@/lib/units';

describe('totalUnits', () => {
    it('menjumlahkan quantity, bukan menghitung baris', () => {
        expect(totalUnits([{ quantity: 2 }])).toBe(2);
        expect(totalUnits([{ quantity: 2 }, { quantity: 3 }])).toBe(5);
    });

    it('bernilai 0 bila tidak ada barang', () => {
        expect(totalUnits([])).toBe(0);
    });
});
