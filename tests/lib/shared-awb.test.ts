import { describe, it, expect } from 'vitest';
import { findKoliProblem, missingBoxmates, rmasOfAwb } from '@/lib/shared-awb';

const pkg = (rmaNumber: string, trackingNumber: string, koliCount = 1) => ({ id: rmaNumber, rmaNumber, trackingNumber, koliCount });

describe('rmasOfAwb', () => {
    const items = [pkg('RMA1', 'JNE1'), pkg('RMA2', 'jne1'), pkg('RMA2', 'JNE1'), pkg('RMA3', 'JNE3')];

    it('mengembalikan setiap RMA di AWB sekali saja', () => {
        expect(rmasOfAwb(items, ' jne1 ')).toEqual(['RMA1', 'RMA2']);
        expect(rmasOfAwb(items, 'JNE3')).toEqual(['RMA3']);
    });

    it('kosong untuk kode RMA', () => {
        expect(rmasOfAwb(items, 'RMA1')).toEqual([]);
    });
});

describe('findKoliProblem', () => {
    it('menerima beberapa RMA dalam satu box, urutan apa pun', () => {
        expect(findKoliProblem([pkg('RMA2', 'jne1', 0), pkg('RMA1', 'JNE1', 1), pkg('RMA3', 'JNE1', 0)])).toBeNull();
    });

    it('menolak koli 0 bila tidak ada box untuk AWB itu', () => {
        expect(findKoliProblem([pkg('RMA1', 'JNE1', 0), pkg('RMA2', 'JNE1', 0)])).toContain('JNE1');
        expect(findKoliProblem([pkg('RMA1', 'JNE1', 1), pkg('RMA2', 'JNE2', 0)])).toContain('JNE2');
    });

    it('tetap membatasi 99 koli', () => {
        expect(findKoliProblem([pkg('RMA1', 'JNE1', 100)])).toBe('Koli harus 1–99.');
    });
});

describe('missingBoxmates', () => {
    const [a, b, c, d] = [pkg('RMA1', 'JNE1', 1), pkg('RMA2', 'JNE1', 0), pkg('RMA3', 'JNE1', 1), pkg('RMA4', 'JNE4', 1)];

    it('menunjukkan RMA satu box yang tertinggal, bukan box lain', () => {
        expect(missingBoxmates([a], [a, b, c, d])).toEqual([b]);
        expect(missingBoxmates([a, b, c], [a, b, c, d])).toEqual([]);
    });
});
