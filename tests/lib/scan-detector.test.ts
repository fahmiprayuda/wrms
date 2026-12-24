import { describe, it, expect } from 'vitest';
import { createScanDetector } from '@/lib/scan-detector';

function type(text: string, gap: number, inTextField: boolean) {
    const feed = createScanDetector();
    let at = 0;
    for (const key of text) feed(key, (at += gap), inTextField);
    return feed('Enter', at + gap, inTextField);
}

describe('createScanDetector', () => {
    it('mengenali scan di kolom teks dan di luarnya', () => {
        expect(type('JNE9928172635', 10, true)).toBe('scan');
        expect(type('JNE9928172635', 120, false)).toBe('scan');
    });

    it('tidak menganggap ketikan tangan atau Enter biasa sebagai scan', () => {
        expect(type('kardus penyok', 120, true)).toBeNull();
        expect(type('', 10, false)).toBeNull();
        expect(type('abc', 10, false)).toBeNull();
    });

    it('menandai karakter pertama dan mengabaikan Shift', () => {
        const feed = createScanDetector();
        expect(['Shift', 'R', 'Shift', 'M', 'A', '1', 'Enter'].map((k, i) => feed(k, i * 10, true))).toEqual([
            null, 'burst-start', null, null, null, null, 'scan',
        ]);
    });

    it('memulai hitungan baru setelah jeda atau setelah scan selesai', () => {
        const feed = createScanDetector();
        for (const [i, k] of [...'catatan'].entries()) feed(k, i * 200, true);
        expect(feed('R', 5000, true)).toBe('burst-start');
        expect(feed('Enter', 5010, true)).toBeNull();
        expect(feed('Enter', 5020, true)).toBeNull();
    });
});
