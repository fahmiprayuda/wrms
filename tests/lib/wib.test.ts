import { describe, it, expect, afterEach, vi } from 'vitest';
import { startOfWibDay, todayInWib, wibDateStamp } from '@/lib/wib';
import { generateHandoverManifestNumber, generateRmaNumber } from '@/constants/rma';

/** 01.30 WIB tanggal 24, saat di UTC masih tanggal 23. */
const dawn = new Date('2026-12-23T18:30:00Z');

describe('Tanggal operasional WIB', () => {
    afterEach(() => vi.useRealTimers());

    it('memakai tanggal WIB sebelum jam 07.00, bukan tanggal UTC', () => {
        expect(todayInWib(dawn)).toBe('2026-12-24');
        expect(wibDateStamp(dawn)).toBe('20261224');
        expect(startOfWibDay(dawn).toISOString()).toBe('2026-12-23T17:00:00.000Z');
    });

    it('nomor manifest dan RMA mengikuti tanggal WIB', () => {
        vi.useFakeTimers();
        vi.setSystemTime(dawn);
        expect(generateHandoverManifestNumber('PCK', 0)).toBe('PCK-MNF-20261224-0001');
        expect(generateRmaNumber(7)).toBe('RMA-20261224-00007');
    });
});
