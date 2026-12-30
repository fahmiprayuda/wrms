import { describe, expect, it } from 'vitest';
import { groupHistoryByDay, historyStart, wibClock, type TaskHistoryEntry } from '@/lib/task-history';

/** 30 Desember 2026 pukul 01:00 WIB, yang masih tanggal 29 di UTC. */
const now = new Date('2026-12-29T18:00:00Z');
const entry = (finishedAt: string): TaskHistoryEntry => ({
    action: 'QC_INSPECTION_COMPLETED',
    label: 'Hasil QC diisi',
    personId: 'qc-1',
    person: 'Dewi',
    manifestNumber: null,
    rmaNumbers: ['RMA-1'],
    finishedAt: new Date(finishedAt),
});

describe('Riwayat Task (Issue #129)', () => {
    it('mengelompokkan menurut tanggal WIB, bukan UTC', () => {
        const days = groupHistoryByDay(
            [entry('2026-12-29T17:30:00Z'), entry('2026-12-29T16:59:00Z'), entry('2026-12-29T01:00:00Z'), entry('2026-12-27T17:00:00Z')],
            now
        );
        expect(days.map((d) => [d.date, d.title, d.isToday, d.entries.length])).toEqual([
            ['2026-12-30', 'Hari ini', true, 1],
            ['2026-12-29', 'Kemarin', false, 2],
            ['2026-12-28', 'Senin, 28 Desember 2026', false, 1],
        ]);
    });

    it('urutan dari yang terbaru dipertahankan, dan tanpa isi tidak ada hari yang tampil', () => {
        const [first, second] = [entry('2026-12-29T16:59:00Z'), entry('2026-12-29T01:00:00Z')];
        expect(groupHistoryByDay([first, second], now)[0].entries).toEqual([first, second]);
        expect(groupHistoryByDay([], now)).toEqual([]);
    });

    it('mencakup 7 hari termasuk hari ini, mulai 00:00 WIB', () => {
        expect(historyStart(now)).toEqual(new Date('2026-12-24T00:00:00+07:00'));
    });

    it('jam ditulis dalam WIB', () => {
        expect(wibClock(new Date('2026-12-29T07:32:00Z'))).toBe('14.32 WIB');
    });
});
