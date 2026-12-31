// @vitest-environment node
import { describe, expect, it } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import { buildPeriods, buildReport, reportQuery, type ReportFacts } from '@/lib/daily-report';
import { buildReportSheet, REPORT_COLUMNS, REPORT_HEADERS } from '@/lib/daily-report-xlsx';
import { parseReportFilter } from '@/services/daily-report-service';

const now = new Date('2026-12-31T10:00:00+07:00');
const parse = (query: string) => parseReportFilter(new URLSearchParams(query), now);

describe('filter Laporan Harian (Issue #131)', () => {
    it('memakai rentang bawaan tampilannya bila tanggalnya kosong', () => {
        expect(parse('')).toEqual({ view: 'day', from: '2026-12-25', to: '2026-12-31' });
        expect(parse('view=month&from=&to=')).toEqual({ view: 'month', from: '2026-01-01', to: '2026-12-31' });
        expect(parse('view=tahunan').view).toBe('day');
    });

    it('membaca rentang yang dipilih, dan sisi yang kosong mengikuti sisi lainnya', () => {
        expect(parse('view=week&from=2026-12-01&to=2026-12-20')).toEqual({ view: 'week', from: '2026-12-01', to: '2026-12-20' });
        expect(parse('from=2026-12-05')).toEqual({ view: 'day', from: '2026-12-05', to: '2026-12-05' });
        const filter = { view: 'week', from: '2026-12-01', to: '2026-12-20' } as const;
        expect(parse(reportQuery(filter).toString())).toEqual(filter);
    });

    it('menolak tanggal yang salah, terbalik, terlalu panjang, dan yang belum terjadi', () => {
        expect(() => parse('from=31-12-2026')).toThrow('YYYY-MM-DD');
        expect(() => parse('from=2026-12-10&to=2026-12-01')).toThrow('Tanggal awal tidak boleh melewati tanggal akhir.');
        expect(() => parse('from=2025-01-01&to=2026-12-31')).toThrow('Rentang maksimal 366 hari.');
        expect(() => parse('from=2027-01-01')).toThrow('Tanggal awal tidak boleh melewati hari ini.');
        expect(parse('from=2026-01-01&to=2026-12-31').from).toBe('2026-01-01');
    });
});

describe('export Laporan Harian (Issue #131)', () => {
    const at = (text: string) => new Date(`${text}:00+07:00`);
    const arrival = { koli: 2, sentToQcAt: null, cancelled: false };
    const facts: ReportFacts = {
        arrivals: [
            { ...arrival, id: 'a', rmaNumber: 'RMA-1', arrivedAt: at('2026-12-30T09:00'), firstQcAt: at('2026-12-31T08:00') },
            { ...arrival, id: 'b', rmaNumber: 'RMA-2', arrivedAt: at('2026-12-30T09:00'), firstQcAt: null },
        ],
        cases: [{ arrivalId: null, rmaNumber: 'RMA-9', openedAt: at('2026-12-30T10:00'), closedAt: at('2026-12-31T09:00'), lost: true, sentToQcAt: null }],
        reQc: [],
        stock: [
            { rmaNumber: 'RMA-6', enteredAt: at('2026-12-01T09:00'), exitedAt: null },
            { rmaNumber: 'RMA-7', enteredAt: at('2026-12-30T11:00'), exitedAt: at('2026-12-31T08:00') },
        ],
        shipped: [{ rmaNumber: 'RMA-8', at: at('2026-12-31T09:00'), koliId: 'k1' }],
    };
    const rowsFor = (from: string) => buildReport(buildPeriods({ view: 'day', from, to: '2026-12-31' }, now), facts);
    const values = (row: ReturnType<typeof buildReportSheet>[number]) => row.map((cell) => (cell as { value?: unknown } | null)?.value ?? null);

    it('urutannya sama dengan di layar, rincian dan koli punya kolom sendiri', () => {
        const [header, ...rows] = buildReportSheet('day', rowsFor('2026-12-30'));
        expect(values(header)).toEqual(REPORT_HEADERS);
        expect(REPORT_HEADERS).toEqual([
            'Periode', 'Inbound (paket)', 'Inbound (koli)', 'Done QC (paket)', 'Re-QC (RMA)', 'Pending QC (paket)', 'Pending QC masih di Inbound',
            'Investigasi (RMA)', 'Investigasi baru', 'Investigasi selesai', 'Investigasi hilang',
            'Stock Control (RMA)', 'Stock Control masuk', 'Stock Control keluar', 'Outbound (RMA)', 'Outbound (koli)', 'Keterangan',
        ]);
        expect(rows.map(values)).toEqual([
            ['Kamis, 31 Des 2026', 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 'Berjalan'],
            ['Rabu, 30 Des 2026', 2, 4, 0, 0, 2, 2, 1, 1, 0, 0, 2, 1, 0, 0, 0, null],
            // Sisa di akhir hari tidak dijumlahkan.
            ['Total', 2, 4, 1, 0, null, null, null, 1, 0, 1, null, 1, 1, 1, 1, null],
        ]);
    });

    it('satu periode tidak perlu baris total, dan filenya bisa ditulis', async () => {
        const sheet = buildReportSheet('day', rowsFor('2026-12-31'));
        expect(sheet).toHaveLength(2);
        expect(REPORT_COLUMNS).toHaveLength(REPORT_HEADERS.length);
        expect((await writeXlsxFile(sheet, { columns: REPORT_COLUMNS }).toBuffer()).length).toBeGreaterThan(0);
    });
});
