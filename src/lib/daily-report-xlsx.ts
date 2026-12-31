import type { Cell, Row } from 'write-excel-file/node';
import { periodLabel, sumReport, type ReportKey, type ReportRow, type ReportTotals, type ReportView } from '@/lib/daily-report';

type Koli = 'inboundKoli' | 'outboundKoli';

/** Angka kecil di layar menjadi kolom sendiri, supaya bisa dijumlahkan dan difilter. */
const COLUMNS: { header: string; key: ReportKey | Koli }[] = [
    { header: 'Inbound (paket)', key: 'inbound' },
    { header: 'Inbound (koli)', key: 'inboundKoli' },
    { header: 'Done QC (paket)', key: 'doneQc' },
    { header: 'Re-QC (RMA)', key: 'reQc' },
    { header: 'Pending QC (paket)', key: 'pendingQc' },
    { header: 'Pending QC masih di Inbound', key: 'atInbound' },
    { header: 'Investigasi (RMA)', key: 'investigation' },
    { header: 'Investigasi baru', key: 'opened' },
    { header: 'Investigasi selesai', key: 'closed' },
    { header: 'Investigasi hilang', key: 'lost' },
    { header: 'Stock Control (RMA)', key: 'stock' },
    { header: 'Stock Control masuk', key: 'stockIn' },
    { header: 'Stock Control keluar', key: 'stockOut' },
    { header: 'Outbound (RMA)', key: 'outbound' },
    { header: 'Outbound (koli)', key: 'outboundKoli' },
];
export const REPORT_HEADERS = ['Periode', ...COLUMNS.map((c) => c.header), 'Keterangan'];
export const REPORT_COLUMNS = [26, ...COLUMNS.map((c) => Math.max(12, c.header.length + 2)), 14].map((width) => ({ width }));

const isKoli = (key: ReportKey | Koli): key is Koli => key === 'inboundKoli' || key === 'outboundKoli';
const amount = (value: number | undefined): Cell => (value === undefined ? null : { type: Number, value });

/** Isi dan urutannya sama dengan tabel di layar. */
export function buildReportSheet(view: ReportView, rows: ReportRow[]): Row[] {
    const totals: Partial<ReportTotals & Record<ReportKey, number>> = sumReport(rows);
    return [
        REPORT_HEADERS.map((value) => ({ value, fontWeight: 'bold' as const })),
        ...rows.toReversed().map((row): Row => [
            { type: String, value: periodLabel(view, row.period) },
            ...COLUMNS.map(({ key }) => amount(isKoli(key) ? row[key] : row.entries[key].length)),
            row.period.running ? { type: String, value: 'Berjalan' } : null,
        ]),
        // Sisa di akhir periode dikosongkan, karena tidak bisa dijumlahkan.
        ...(rows.length > 1 ? [[{ type: String, value: 'Total' }, ...COLUMNS.map(({ key }) => amount(totals[key])), null] as Row] : []),
    ];
}
