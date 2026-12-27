import { describe, expect, it } from 'vitest';
import {
    canSeePrintNotifications,
    completedAtLabel,
    isCollapsed,
    printStatusLabel,
    recordPrintSchema,
    rejectedCount,
} from '@/lib/print-notification';

describe('notifikasi surat jalan (Issue #103)', () => {
    it('hanya untuk Operator', () => {
        expect(canSeePrintNotifications('OPERATOR')).toBe(true);
        for (const role of ['SUPER_ADMIN', 'WAREHOUSE_LEAD', 'QC_INSPECTOR', 'REVERSE_LOGISTIC', null, undefined]) {
            expect(canSeePrintNotifications(role)).toBe(false);
        }
    });

    it('menampilkan tanggal hanya bila bukan hari ini menurut WIB', () => {
        const now = new Date('2026-12-27T18:00:00Z'); // 28 Des 01.00 WIB
        expect(completedAtLabel('2026-12-27T17:20:00Z', now)).toBe('pukul 00.20');
        expect(completedAtLabel('2026-12-27T07:20:00Z', now)).toBe('27 Des pukul 14.20');
    });

    it('kartu tetap kecil sampai ada surat jalan baru', () => {
        expect(isCollapsed([{ id: 'a' }, { id: 'b' }], ['a', 'b'])).toBe(true);
        expect(isCollapsed([{ id: 'b' }], ['a', 'b'])).toBe(true);
        expect(isCollapsed([{ id: 'b' }, { id: 'c' }], ['a', 'b'])).toBe(false);
        expect(isCollapsed([{ id: 'a' }], [])).toBe(false);
    });

    it('status cetak di Manifest History kosong untuk manifest yang tidak ditagih', () => {
        expect(printStatusLabel({ needsPrint: false, printedAt: null, printedBy: null })).toBeNull();
        expect(printStatusLabel({ needsPrint: true, printedAt: null, printedBy: null })).toBe('Belum dicetak');
        expect(printStatusLabel({ needsPrint: true, printedAt: new Date('2026-12-27T07:20:00Z'), printedBy: { name: 'Budi' } })).toBe(
            'Dicetak Budi, 27 Des 14.20'
        );
    });

    it('membaca jumlah tolakan dari audit log apa pun bentuknya', () => {
        expect(rejectedCount({ rejected: ['RMA1', 'RMA2'] })).toBe(2);
        for (const state of [null, undefined, {}, { rejected: null }, 'x']) expect(rejectedCount(state)).toBe(0);
    });

    it('menolak pencatatan cetak tanpa manifest', () => {
        expect(recordPrintSchema.safeParse({}).success).toBe(false);
        expect(recordPrintSchema.safeParse({ manifestId: 'm1' }).success).toBe(true);
    });
});
