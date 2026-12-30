import { describe, expect, it } from 'vitest';
import { ageLabel, agoLabel, latestOf, oldestOf } from '@/lib/age';

const now = new Date('2026-12-28T10:00:00Z');
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

describe('umur pekerjaan (Issue #117)', () => {
    it.each([
        [0.5, '< 1 jam'],
        [1, '1 jam'],
        [23.9, '23 jam'],
        [24, '1 hari'],
        [71, '2 hari'],
    ])('%s jam yang lalu ditulis "%s"', (hours, label) => {
        expect(ageLabel(hoursAgo(hours), now)).toBe(label);
        expect(ageLabel(hoursAgo(hours).toISOString(), now)).toBe(label);
    });

    it('jam server yang sedikit lebih lambat tidak menghasilkan umur negatif', () => {
        expect(ageLabel(new Date(now.getTime() + 60_000), now)).toBe('< 1 jam');
    });

    it('memilih yang terbaru dan terlama, mengabaikan yang kosong', () => {
        const [a, b] = [hoursAgo(5), hoursAgo(1)];
        expect(latestOf(a, null, b, undefined)).toEqual(b);
        expect(oldestOf([b, null, a])).toEqual(a);
        expect(latestOf(null, undefined)).toBeNull();
        expect(oldestOf([])).toBeNull();
    });
});

describe('waktu tunggu di halaman Task (Issue #127)', () => {
    it.each([
        [0, 'baru saja'],
        [59 / 60, 'baru saja'],
        [1, '1 menit lalu'],
        [59.9, '59 menit lalu'],
        [60, '1 jam lalu'],
        [180, '3 jam lalu'],
        [24 * 60 - 1, '23 jam lalu'],
        [48 * 60, '2 hari lalu'],
        [-1, 'baru saja'],
    ])('%s menit yang lalu ditulis "%s"', (minutes, label) => {
        expect(agoLabel(hoursAgo(minutes / 60), now)).toBe(label);
    });
});
