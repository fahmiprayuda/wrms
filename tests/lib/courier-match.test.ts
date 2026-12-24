import { describe, it, expect } from 'vitest';
import { courierMismatch } from '@/lib/courier-match';

describe('courierMismatch', () => {
    it('mengembalikan ekspedisi master bila berbeda', () => {
        expect(courierMismatch('JNE Express', 'SiCepat')).toBe('SiCepat');
    });

    it('diam bila sama, tidak diketahui, atau petugas memilih Lainnya', () => {
        expect(courierMismatch('SiCepat', ' sicepat ')).toBeNull();
        expect(courierMismatch('SiCepat', null)).toBeNull();
        expect(courierMismatch('SiCepat', '')).toBeNull();
        expect(courierMismatch('Lainnya', 'SiCepat')).toBeNull();
    });
});
