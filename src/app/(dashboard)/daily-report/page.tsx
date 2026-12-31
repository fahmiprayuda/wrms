import React from 'react';
import Link from 'next/link';
import { Geist, JetBrains_Mono, Outfit } from 'next/font/google';
import { clsx } from 'clsx';
import { Download } from 'lucide-react';
import { ReportChart } from '@/components/daily-report/report-chart';
import { ReportTable, type OpenCell } from '@/components/daily-report/report-table';
import { withPageAccess } from '@/components/ui/page-access';
import { isReportKey, REPORT_VIEW_LABELS, REPORT_VIEWS, reportQuery, type ReportFilter } from '@/lib/daily-report';
import { todayInWib } from '@/lib/wib';
import { DailyReportService, parseReportFilter, type DailyReport } from '@/services/daily-report-service';

export const metadata = {
  title: 'Laporan Harian — WRMS',
  description: 'Barang yang datang, selesai QC, diinvestigasi, disimpan, dan keluar gudang per hari, minggu, atau bulan',
};

export const dynamic = 'force-dynamic';

const geist = Geist({ subsets: ['latin'] });
const heading = Outfit({ subsets: ['latin'], variable: '--font-report-heading' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-report-mono' });

const fullDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' });
const inputClass =
  'h-9 px-3 rounded-lg border border-[#C3C5D3] bg-white text-[13px] text-[#191C1E] focus:outline-none focus:border-[#0037B0]';
const buttonClass =
  'h-9 px-4 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0037B0]';

/** Angka yang diklik, atau null bila tautannya tidak lagi menunjuk ke angka yang ada isinya. */
function openCell(params: URLSearchParams, rows: DailyReport['rows']): OpenCell | null {
  const [date, key] = (params.get('open') ?? '').split('.');
  const row = rows.find((r) => r.period.date === date);
  if (!row || !isReportKey(key) || row.entries[key].length === 0) return null;
  return { date, key, page: Math.max(1, Math.trunc(Number(params.get('page'))) || 1) };
}

async function DailyReportPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const params = new URLSearchParams(
    Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === 'string')
  );

  let filter: ReportFilter;
  let error: string | null = null;
  try {
    filter = parseReportFilter(params);
  } catch (e) {
    error = (e as Error).message;
    filter = parseReportFilter(new URLSearchParams({ view: params.get('view') ?? '' }));
  }
  const report = error ? null : await DailyReportService.getReport(filter);
  const today = todayInWib();
  // Rentang yang salah tetap di isiannya, supaya tinggal dibetulkan.
  const from = params.get('from') || filter.from;
  const to = params.get('to') || filter.to;

  return (
    <div className={clsx(geist.className, heading.variable, mono.variable, '@container max-w-7xl mx-auto py-2 space-y-6 text-[#191C1E]')}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="max-w-xl">
          <h1 className="font-(family-name:--font-report-heading) text-4xl font-bold tracking-tight">Laporan Harian</h1>
          <p className="mt-2 text-sm leading-5 text-[#434655]">
            Barang yang masuk, diproses, disimpan, dan keluar gudang, menurut tanggal WIB. Klik angkanya untuk melihat nomor RMA.
          </p>
        </div>
        <nav aria-label="Tampilan laporan" className="flex gap-1 rounded-full bg-[#E0E1F4] p-1">
          {REPORT_VIEWS.map((view) => (
            <Link
              key={view}
              href={`/daily-report?view=${view}`}
              aria-current={view === filter.view ? 'page' : undefined}
              className={clsx(
                'rounded-full px-4 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0037B0]',
                view === filter.view ? 'bg-white text-[#0037B0]' : 'text-[#434655] hover:text-[#0037B0]'
              )}
            >
              {REPORT_VIEW_LABELS[view]}
            </Link>
          ))}
        </nav>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <form method="get" key={`${from}|${to}`} className="flex flex-wrap items-end gap-3 text-xs font-medium text-[#434655]">
            <input type="hidden" name="view" value={filter.view} />
            <label className="flex flex-col gap-1">
              Dari tanggal
              <input type="date" name="from" defaultValue={from} max={today} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1">
              Sampai tanggal
              <input type="date" name="to" defaultValue={to} max={today} className={inputClass} />
            </label>
            <button type="submit" className={clsx(buttonClass, 'bg-[#0037B0] text-white hover:bg-[#002B8A]')}>Tampilkan</button>
          </form>
          {report && report.rows.length > 0 && (
            <a href={`/api/daily-report/export?${reportQuery(filter)}`} className={clsx(buttonClass, 'border border-[#C3C5D3] bg-white hover:bg-[#F2F4F6]')}>
              <Download aria-hidden className="w-3.5 h-3.5" />
              Export Excel
            </a>
          )}
        </div>
        {error && <p role="alert" className="text-[13px] font-medium text-rose-700">{error}</p>}
        {report?.recordedSince && (
          <p className="text-[13px] text-[#434655]">
            Data tercatat mulai {fullDate.format(report.recordedSince)}, jadi tanggal sebelumnya tidak ditampilkan.
          </p>
        )}
      </div>

      {report && report.rows.length > 0 && (
        <>
          <ReportChart view={filter.view} rows={report.rows} />
          <ReportTable filter={filter} rows={report.rows} open={openCell(params, report.rows)} />
        </>
      )}
      {report?.rows.length === 0 && (
        <p className="rounded-2xl border border-[#E1E2EB] bg-white p-10 text-center text-sm text-[#434655]">
          Belum ada barang yang datang pada rentang tanggal ini.
        </p>
      )}
    </div>
  );
}

export default withPageAccess('/daily-report', DailyReportPage);
