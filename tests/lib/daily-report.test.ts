import { describe, expect, it } from 'vitest';
import {
    buildPeriods,
    buildReport,
    defaultRange,
    entryTime,
    EVENT_KEYS,
    isReportKey,
    periodLabel,
    periodStart,
    periodTick,
    reportUnit,
    sumReport,
    type ArrivalFact,
    type CaseFact,
    type ReportFacts,
    type ReportKey,
    type ReportView,
    type StockFact,
} from '@/lib/daily-report';

/** "2026-12-28 09:00" dalam WIB. */
const wib = (text: string) => new Date(`${text.replace(' ', 'T')}:00+07:00`);
/** 31 Desember 2026 pukul 01:00 WIB, yang masih tanggal 30 di UTC. */
const now = wib('2026-12-31 01:00');

describe('periode Laporan Harian (Issue #131)', () => {
    it('awalnya 7 hari, 8 minggu, dan 12 bulan terakhir menurut tanggal WIB', () => {
        expect(defaultRange('day', now)).toEqual({ from: '2026-12-25', to: '2026-12-31' });
        expect(defaultRange('week', now)).toEqual({ from: '2026-11-09', to: '2026-12-31' });
        expect(defaultRange('month', now)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
        for (const [view, count] of [['day', 7], ['week', 8], ['month', 12]] as const) {
            expect(buildPeriods({ view, ...defaultRange(view, now) }, now)).toHaveLength(count);
        }
    });

    it('minggu dimulai Senin', () => {
        expect(periodStart('week', '2026-12-28')).toBe('2026-12-28');
        expect(periodStart('week', '2027-01-03')).toBe('2026-12-28');
        expect(periodStart('week', '2027-01-04')).toBe('2027-01-04');
    });

    it('batasnya 00:00 WIB, dan yang belum selesai ditandai berjalan', () => {
        const days = buildPeriods({ view: 'day', from: '2026-12-30', to: '2026-12-31' }, now);
        expect(days).toEqual([
            { date: '2026-12-30', start: wib('2026-12-30 00:00'), end: wib('2026-12-31 00:00'), running: false },
            { date: '2026-12-31', start: wib('2026-12-31 00:00'), end: wib('2027-01-01 00:00'), running: true },
        ]);
    });

    it('minggu dan bulan selalu utuh walaupun rentangnya mulai di tengah, dan yang belum mulai tidak ikut', () => {
        const dates = (view: ReportView, from: string, to: string) => buildPeriods({ view, from, to }, now).map((p) => p.date);
        expect(dates('week', '2026-12-16', '2026-12-22')).toEqual(['2026-12-14', '2026-12-21']);
        expect(dates('month', '2026-01-31', '2026-03-01')).toEqual(['2026-01-01', '2026-02-01', '2026-03-01']);
        expect(dates('month', '2025-12-15', '2026-01-02')).toEqual(['2025-12-01', '2026-01-01']);
        expect(dates('day', '2026-12-30', '2027-01-20')).toEqual(['2026-12-30', '2026-12-31']);
    });

    it('menulis nama periodenya', () => {
        const [day] = buildPeriods({ view: 'day', from: '2026-12-30', to: '2026-12-30' }, now);
        const [week] = buildPeriods({ view: 'week', from: '2026-12-30', to: '2026-12-30' }, now);
        const [month] = buildPeriods({ view: 'month', from: '2026-12-30', to: '2026-12-30' }, now);
        expect([periodLabel('day', day), periodTick('day', day)]).toEqual(['Rabu, 30 Des 2026', '30 Des']);
        expect([periodLabel('week', week), periodTick('week', week)]).toEqual(['28 Des – 3 Jan 2027', '28 Des']);
        expect([periodLabel('month', month), periodTick('month', month)]).toEqual(['Desember 2026', 'Des 26']);
    });
});

const arrival = (rmaNumber: string, arrivedAt: string, over: Partial<ArrivalFact> = {}): ArrivalFact => ({
    id: rmaNumber,
    rmaNumber,
    arrivedAt: wib(arrivedAt),
    koli: 1,
    sentToQcAt: null,
    firstQcAt: null,
    cancelled: false,
    ...over,
});
const stored = (rmaNumber: string, enteredAt: string, exitedAt?: string): StockFact => ({
    rmaNumber,
    enteredAt: wib(enteredAt),
    exitedAt: exitedAt ? wib(exitedAt) : null,
});
const caseOf = (rmaNumber: string, openedAt: string, over: Partial<CaseFact> = {}): CaseFact => ({
    arrivalId: rmaNumber,
    rmaNumber,
    openedAt: wib(openedAt),
    closedAt: null,
    lost: false,
    sentToQcAt: null,
    ...over,
});

const NONE: ReportFacts = { arrivals: [], cases: [], reQc: [], stock: [], shipped: [] };
/** 28 (Senin) sampai 31 Desember 2026. */
const range = { from: '2026-12-28', to: '2026-12-31' };
const report = (facts: Partial<ReportFacts>, view: ReportView = 'day') =>
    buildReport(buildPeriods({ view, ...range }, now), { ...NONE, ...facts });
/** Isi satu kolom untuk tanggal 28, 29, 30, dan 31. */
const column = (facts: Partial<ReportFacts>, key: ReportKey) =>
    report(facts).map((row) => row.entries[key].map((e) => e.rmaNumber).join(' '));

describe('kejadian per periode (Issue #131)', () => {
    it('hari berganti pukul 00:00 WIB', () => {
        const arrivals = [arrival('A', '2026-12-28 23:59'), arrival('B', '2026-12-29 00:00')];
        expect(column({ arrivals }, 'inbound')).toEqual(['A', 'B', '', '']);
    });

    it('mencatat datang dan selesai QC pada tanggalnya masing-masing', () => {
        const arrivals = [
            arrival('A', '2026-12-28 09:00', { koli: 2, firstQcAt: wib('2026-12-29 10:00') }),
            // Datang sebelum rentangnya: hanya kejadian di dalam rentang yang dihitung.
            arrival('B', '2026-12-20 09:00', { firstQcAt: wib('2026-12-29 09:00') }),
        ];
        expect(column({ arrivals }, 'inbound')).toEqual(['A', '', '', '']);
        expect(column({ arrivals }, 'doneQc')).toEqual(['', 'B A', '', '']);
        expect(report({ arrivals }).map((r) => r.inboundKoli)).toEqual([2, 0, 0, 0]);
    });

    it('Inbound, Done QC, dan Pending QC menghitung paket, karena tiap paket punya form QC sendiri', () => {
        const arrivals = [
            arrival('A', '2026-12-28 09:00', { koli: 2, firstQcAt: wib('2026-12-29 10:00') }),
            arrival('A', '2026-12-28 15:00', { id: 'A2', firstQcAt: wib('2026-12-29 11:00') }),
        ];
        expect(column({ arrivals }, 'inbound')).toEqual(['A A', '', '', '']);
        expect(column({ arrivals }, 'pendingQc')).toEqual(['A A', '', '', '']);
        expect(column({ arrivals }, 'atInbound')).toEqual(['A A', '', '', '']);
        expect(column({ arrivals }, 'doneQc')).toEqual(['', 'A A', '', '']);
        expect(report({ arrivals })[0].inboundKoli).toBe(3);
        expect(['inbound', 'doneQc', 'pendingQc', 'atInbound'].map((key) => reportUnit(key as ReportKey))).toEqual(Array(4).fill('paket'));
        expect(['stock', 'stockIn', 'stockOut'].map((key) => reportUnit(key as ReportKey))).toEqual(Array(3).fill('barang'));
        expect(['reQc', 'investigation', 'outbound'].map((key) => reportUnit(key as ReportKey))).toEqual(Array(3).fill('RMA'));
    });

    it('Re-QC menghitung tiap putaran QC Ulang', () => {
        const reQc = ['2026-12-29 09:00', '2026-12-29 15:00'].map((at) => ({ rmaNumber: 'A', at: wib(at) }));
        expect(column({ reQc }, 'reQc')).toEqual(['', 'A A', '', '']);
    });

    it('Outbound menghitung RMA, dan box yang dipakai bersama satu koli', () => {
        const at = wib('2026-12-30 16:00');
        const shipped = [
            { rmaNumber: 'A', at, koliId: 'box-1' },
            { rmaNumber: 'B', at, koliId: 'box-1' },
            { rmaNumber: 'C', at, koliId: 'box-1' },
            { rmaNumber: 'C', at, koliId: 'box-2' },
        ];
        expect(column({ shipped }, 'outbound')).toEqual(['', '', 'A B C', '']);
        expect(report({ shipped })[2].outboundKoli).toBe(2);
    });

    it('jumlah harian sama dengan jumlah mingguan dan bulanan', () => {
        const facts: Partial<ReportFacts> = {
            // A datang di dua hari berbeda dalam satu minggu.
            arrivals: [arrival('A', '2026-12-28 09:00', { firstQcAt: wib('2026-12-28 10:00') }), arrival('A', '2026-12-30 09:00', { id: 'A2' }), arrival('B', '2026-12-30 09:00')],
            cases: [caseOf('B', '2026-12-30 10:00', { closedAt: wib('2026-12-30 12:00') })],
            reQc: [{ rmaNumber: 'C', at: wib('2026-12-29 09:00') }],
            stock: [stored('C', '2026-12-28 09:00', '2026-12-29 08:00'), stored('C', '2026-12-29 15:00', '2026-12-30 08:00')],
            shipped: [{ rmaNumber: 'C', at: wib('2026-12-30 09:00'), koliId: 'k' }],
        };
        const daily = sumReport(report(facts));
        expect(daily).toMatchObject({ inbound: 3, doneQc: 1, reQc: 1, opened: 1, closed: 1, lost: 0, stockIn: 2, stockOut: 2, outbound: 1 });
        expect(sumReport(report(facts, 'week'))).toEqual(daily);
        expect(sumReport(report(facts, 'month'))).toEqual(daily);
    });

    it('RMA yang keluar di beberapa koli dihitung lagi hanya kalau tanggal WIB-nya berbeda', () => {
        const twice = (first: string, second: string) =>
            report({ shipped: [first, second].map((at) => ({ rmaNumber: 'A', at: wib(at), koliId: at })) }, 'week')[0].entries.outbound.length;
        // Pukul 06:00 dan 08:00 WIB ada di dua tanggal UTC yang berbeda.
        expect(twice('2026-12-29 06:00', '2026-12-29 08:00')).toBe(1);
        expect(twice('2026-12-28 23:30', '2026-12-29 00:30')).toBe(2);
    });

    it('sisa di akhir periode tidak ikut dijumlahkan', () => {
        expect(Object.keys(sumReport(report({}))).sort()).toEqual([...EVENT_KEYS, 'inboundKoli', 'outboundKoli'].sort());
    });
});

describe('Pending QC dan Investigasi di akhir periode (Issue #131)', () => {
    it('RMA menunggu QC sejak datang sampai hasil pertamanya disimpan', () => {
        const arrivals = [
            arrival('A', '2026-12-28 09:00', { firstQcAt: wib('2026-12-30 08:00') }),
            arrival('B', '2026-12-29 09:00', { firstQcAt: wib('2026-12-29 17:00') }),
            // Sudah menunggu sejak sebelum rentangnya.
            arrival('C', '2026-12-01 09:00'),
        ];
        expect(column({ arrivals }, 'pendingQc')).toEqual(['C A', 'C A', 'C', 'C']);
    });

    it('memisahkan yang masih di Inbound dari yang sudah diserahkan ke QC', () => {
        const arrivals = [arrival('A', '2026-12-28 09:00', { sentToQcAt: wib('2026-12-29 08:00') })];
        expect(column({ arrivals }, 'atInbound')).toEqual(['A', '', '', '']);
        expect(column({ arrivals }, 'pendingQc')).toEqual(['A', 'A', 'A', 'A']);
    });

    it('paket yang dicari hanya dihitung di Investigasi, lalu kembali ke Pending QC setelah ketemu', () => {
        const facts = {
            arrivals: [arrival('A', '2026-12-28 09:00', { sentToQcAt: wib('2026-12-28 10:00') })],
            cases: [caseOf('A', '2026-12-29 09:00', { closedAt: wib('2026-12-30 09:00') })],
        };
        expect(column(facts, 'pendingQc')).toEqual(['A', '', 'A', 'A']);
        expect(column(facts, 'investigation')).toEqual(['', 'A', '', '']);
        expect(column(facts, 'opened')).toEqual(['', 'A', '', '']);
        expect(column(facts, 'closed')).toEqual(['', '', 'A', '']);
    });

    it('paket yang hilang tercatat di tanggal kasusnya ditutup dan tidak kembali ke Pending QC', () => {
        const facts = {
            arrivals: [arrival('A', '2026-12-28 09:00')],
            cases: [caseOf('A', '2026-12-28 10:00', { closedAt: wib('2026-12-29 09:00'), lost: true })],
        };
        expect(column(facts, 'pendingQc')).toEqual(['', '', '', '']);
        expect(column(facts, 'investigation')).toEqual(['A', '', '', '']);
        expect(column(facts, 'lost')).toEqual(['', 'A', '', '']);
        expect(column(facts, 'closed')).toEqual(['', '', '', '']);
        expect(column(facts, 'inbound')).toEqual(['A', '', '', '']);
    });

    it('kasus barang yang sudah di-QC tidak mengurangi Pending QC milik paket lain', () => {
        const facts = {
            arrivals: [arrival('A', '2026-12-28 09:00')],
            cases: [caseOf('A', '2026-12-28 10:00', { arrivalId: null })],
        };
        expect(column(facts, 'pendingQc')).toEqual(['A', 'A', 'A', 'A']);
        expect(column(facts, 'investigation')).toEqual(['A', 'A', 'A', 'A']);
    });

    it('beberapa kasus untuk satu RMA dihitung sekali', () => {
        const cases = (result: Partial<CaseFact> = {}) => [
            caseOf('A', '2026-12-28 10:00', { arrivalId: null, ...result }),
            caseOf('A', '2026-12-28 09:00', { arrivalId: 'lain', ...result }),
        ];
        const first = [{ rmaNumber: 'A', at: wib('2026-12-28 09:00') }];
        expect(report({ cases: cases() })[0].entries).toMatchObject({ investigation: first, opened: first });
        const closedAt = wib('2026-12-29 09:00');
        expect(column({ cases: cases({ closedAt }) }, 'closed')).toEqual(['', 'A', '', '']);
        expect(column({ cases: cases({ closedAt, lost: true }) }, 'lost')).toEqual(['', 'A', '', '']);
    });

    it('paket yang pernah ditolak QC tidak terbaca masih di Inbound sebelum ditolak', () => {
        // Diserahkan tanggal 28, ditolak tanggal 29, ketemu tanggal 30. Serah terima di kedatangannya sudah yang kedua.
        const facts = {
            arrivals: [arrival('A', '2026-12-28 09:00', { sentToQcAt: wib('2026-12-30 08:00') })],
            cases: [caseOf('A', '2026-12-29 09:00', { closedAt: wib('2026-12-30 09:00'), sentToQcAt: wib('2026-12-28 10:00') })],
        };
        expect(column(facts, 'pendingQc')).toEqual(['A', '', 'A', 'A']);
        expect(column(facts, 'atInbound')).toEqual(['', '', '', '']);
    });

    it('RMA yang dibatalkan tidak menunggu QC, tetapi tetap tercatat pernah datang', () => {
        const arrivals = [arrival('A', '2026-12-28 09:00', { cancelled: true })];
        expect(column({ arrivals }, 'inbound')).toEqual(['A', '', '', '']);
        expect(column({ arrivals }, 'pendingQc')).toEqual(['', '', '', '']);
    });

    it('mingguan dan bulanan memakai kondisi di akhir periodenya', () => {
        const facts = { arrivals: [arrival('A', '2026-12-28 09:00', { firstQcAt: wib('2026-12-30 08:00') }), arrival('B', '2026-12-29 09:00')] };
        expect(report(facts, 'week').map((r) => r.entries.pendingQc.map((e) => e.rmaNumber))).toEqual([['B']]);
        expect(report(facts, 'month').map((r) => r.entries.pendingQc.map((e) => e.rmaNumber))).toEqual([['B']]);
    });
});

describe('stok di Stock Control (Issue #131)', () => {
    it('barang dihitung stok sejak diterima sampai keluar, dan yang keluar di hari yang sama tidak menjadi sisa', () => {
        const stock = [
            // Sudah disimpan sejak sebelum rentangnya.
            stored('A', '2026-12-01 09:00', '2026-12-30 10:00'),
            stored('B', '2026-12-28 09:00'),
            stored('C', '2026-12-29 09:00', '2026-12-29 15:00'),
        ];
        expect(column({ stock }, 'stock')).toEqual(['A B', 'A B', 'B', 'B']);
        expect(column({ stock }, 'stockIn')).toEqual(['B', 'C', '', '']);
        expect(column({ stock }, 'stockOut')).toEqual(['', 'C', 'A', '']);
    });

    it('stok kemarin + masuk - keluar = stok hari ini, walaupun barang yang sama bolak-balik dalam sehari', () => {
        const stock = [
            stored('A', '2026-12-27 09:00', '2026-12-28 09:00'),
            // Diambil untuk QC Ulang dua kali, lalu diserahkan ke Packer.
            stored('A', '2026-12-28 11:00', '2026-12-28 13:00'),
            stored('A', '2026-12-28 15:00', '2026-12-28 16:00'),
            stored('B', '2026-12-28 10:00', '2026-12-30 23:59'),
            stored('C', '2026-12-29 00:00'),
        ];
        const rows = report({ stock });
        expect(rows.map((r) => [r.entries.stockIn.length, r.entries.stockOut.length, r.entries.stock.length])).toEqual([[3, 3, 1], [1, 0, 2], [0, 1, 1], [0, 0, 1]]);
        let previous = 1;
        for (const { entries } of rows) {
            expect(entries.stock).toHaveLength(previous + entries.stockIn.length - entries.stockOut.length);
            previous = entries.stock.length;
        }
    });

    it('mingguan memakai stok di akhir minggunya', () => {
        const stock = [stored('A', '2026-12-01 09:00', '2026-12-30 10:00'), stored('B', '2026-12-28 09:00')];
        expect(report({ stock }, 'week').map((r) => r.entries.stock.map((e) => e.rmaNumber))).toEqual([['B']]);
    });
});

describe('daftar RMA di belakang angka (Issue #131)', () => {
    const entry = { rmaNumber: 'A', at: wib('2026-12-28 14:32') };

    it('kejadian harian ditulis jamnya, mingguan tanggalnya, dan sisa ditulis sejak kapan', () => {
        expect(entryTime('day', 'inbound', entry)).toBe('14.32 WIB');
        expect(entryTime('week', 'inbound', entry)).toBe('28 Des 2026');
        expect(entryTime('day', 'pendingQc', entry)).toBe('sejak 28 Des 2026');
        expect(entryTime('day', 'stock', entry)).toBe('sejak 28 Des 2026');
    });

    it('hanya mengenal kolom yang ada', () => {
        expect(isReportKey('atInbound')).toBe(true);
        for (const key of ['constructor', '__proto__', 'inboundKoli', '']) expect(isReportKey(key)).toBe(false);
    });
});
