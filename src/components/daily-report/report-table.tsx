import React from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { X } from 'lucide-react';
import {
  entryTime,
  isRemaining,
  periodLabel,
  REPORT_KEY_LABELS,
  reportQuery,
  reportUnit,
  sumReport,
  type ReportFilter,
  type ReportKey,
  type ReportRow,
  type ReportView,
} from '@/lib/daily-report';

/** Angka yang daftar RMA-nya sedang dibuka. */
export interface OpenCell {
  /** Tanggal hari pertama periodenya. */
  date: string;
  key: ReportKey;
  page: number;
}

interface Column {
  key: ReportKey;
  /** Satuan dan yang dihitung, ditulis di bawah nama kolomnya. */
  caption: (periodEnd: string) => string;
  koli?: 'inboundKoli' | 'outboundKoli';
  /** Angka kecil di bawah angka utama, hanya ditulis bila ada. */
  details?: { key: ReportKey; label: string }[];
}

const COLUMNS: Column[] = [
  { key: 'inbound', caption: () => 'paket dari kurir', koli: 'inboundKoli' },
  { key: 'doneQc', caption: () => 'paket, di luar Re-QC' },
  { key: 'reQc', caption: () => 'RMA QC ulang' },
  { key: 'pendingQc', caption: (periodEnd) => `paket di ${periodEnd}`, details: [{ key: 'atInbound', label: 'di Inbound' }] },
  {
    key: 'investigation',
    caption: (periodEnd) => `RMA di ${periodEnd}`,
    details: [
      { key: 'opened', label: 'baru' },
      { key: 'closed', label: 'selesai' },
      { key: 'lost', label: 'hilang' },
    ],
  },
  {
    key: 'stock',
    caption: (periodEnd) => `barang di ${periodEnd}`,
    details: [
      { key: 'stockIn', label: 'masuk' },
      { key: 'stockOut', label: 'keluar' },
    ],
  },
  { key: 'outbound', caption: () => 'RMA ke kurir', koli: 'outboundKoli' },
];
const PERIOD_END: Record<ReportView, string> = { day: 'akhir hari', week: 'akhir minggu', month: 'akhir bulan' };
const RMA_PAGE_SIZE = 100;

const LINK = 'rounded-xs hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0037B0]';
const BLUE = 'text-[#0037B0]';
const cellClass = 'py-3 px-2.5 last:pr-5 tabular-nums';
const periodClass = 'py-3 pl-5 pr-2.5 text-left';
const mainNumber = 'text-[15px] font-semibold';

const formatter = new Intl.NumberFormat('id-ID');
const number = (value: number) => formatter.format(value);

function pageHref(filter: ReportFilter, open: OpenCell | null): string {
  const query = reportQuery(filter);
  if (open) query.set('open', `${open.date}.${open.key}`);
  if (open && open.page > 1) query.set('page', String(open.page));
  return `/daily-report?${query}`;
}

/** Tautan di halaman ini sendiri: posisi gulirnya tetap, dan tidak dimuat sebelum diklik. */
const ReportLink = (props: React.ComponentProps<typeof Link>) => <Link scroll={false} prefetch={false} {...props} />;

const Details = ({ children }: { children: React.ReactNode }) => (
  <span className="mt-0.5 flex justify-end gap-x-2 text-xs leading-4 whitespace-nowrap text-[#434655] empty:hidden">{children}</span>
);

/** Angka yang membuka atau menutup daftar RMA-nya. Nol tidak punya daftar. */
function CountLink({ filter, row, cell, open, suffix = '', className }: {
  filter: ReportFilter;
  row: ReportRow;
  cell: ReportKey;
  open: OpenCell | null;
  suffix?: string;
  className?: string;
}) {
  const total = row.entries[cell].length;
  if (total === 0) return <span className={clsx(className, 'text-[#434655]')}>0{suffix}</span>;
  const isOpen = open?.date === row.period.date && open.key === cell;
  return (
    <ReportLink
      href={pageHref(filter, isOpen ? null : { date: row.period.date, key: cell, page: 1 })}
      aria-expanded={isOpen}
      aria-label={`${REPORT_KEY_LABELS[cell]} ${periodLabel(filter.view, row.period)}: ${number(total)} ${reportUnit(cell)}`}
      className={clsx(className, LINK, cell === 'lost' ? 'font-semibold text-rose-700' : BLUE, isOpen && 'underline')}
    >
      {number(total)}{suffix}
    </ReportLink>
  );
}

/** Nomor RMA di belakang satu angka. */
function RmaList({ filter, row, open }: { filter: ReportFilter; row: ReportRow; open: OpenCell }) {
  const entries = row.entries[open.key];
  const pageCount = Math.max(1, Math.ceil(entries.length / RMA_PAGE_SIZE));
  const page = Math.min(open.page, pageCount);
  const title = `${REPORT_KEY_LABELS[open.key]} · ${periodLabel(filter.view, row.period)}`;
  const textLink = clsx(LINK, BLUE, 'font-semibold');
  return (
    <section aria-label={title} className="space-y-3 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold">
          {title} <span className="font-normal text-[#434655]">({number(entries.length)} {reportUnit(open.key)})</span>
        </h2>
        <ReportLink href={pageHref(filter, null)} className={clsx(textLink, 'inline-flex items-center gap-1')}>
          <X aria-hidden className="w-3.5 h-3.5" />
          Tutup
        </ReportLink>
      </div>
      <ul aria-label="Nomor RMA" className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
        {entries.slice((page - 1) * RMA_PAGE_SIZE, page * RMA_PAGE_SIZE).map((entry, i) => (
          <li key={i} className="rounded-xl border border-[#E1E2EB] bg-white px-3 py-2">
            <Link
              href={`/rma/${encodeURIComponent(entry.rmaNumber)}`}
              prefetch={false}
              className={clsx(textLink, 'block font-(family-name:--font-report-mono) wrap-anywhere')}
            >
              {entry.rmaNumber}
            </Link>
            <span className="text-xs text-[#434655]">{entryTime(filter.view, open.key, entry)}</span>
          </li>
        ))}
      </ul>
      {pageCount > 1 && (
        <div className="flex items-center justify-between">
          {page > 1 ? <ReportLink href={pageHref(filter, { ...open, page: page - 1 })} className={textLink}>← Sebelumnya</ReportLink> : <span />}
          <span className="text-[#434655]">Halaman {page} dari {pageCount}</span>
          {page < pageCount ? <ReportLink href={pageHref(filter, { ...open, page: page + 1 })} className={textLink}>Berikutnya →</ReportLink> : <span />}
        </div>
      )}
    </section>
  );
}

/** Angka per periode, yang terbaru di atas. `rows` urut dari yang paling lama. */
export function ReportTable({ filter, rows, open }: { filter: ReportFilter; rows: ReportRow[]; open: OpenCell | null }) {
  const periodEnd = PERIOD_END[filter.view];
  const totals = sumReport(rows);
  return (
    <div className="space-y-2">
      <div className="rounded-2xl border border-[#E1E2EB] bg-white overflow-x-auto">
        <table className="w-full text-sm text-right align-top">
          <caption className="sr-only">Barang masuk, diproses, disimpan, dan keluar per periode</caption>
          <thead>
            <tr className="align-bottom">
              <th scope="col" className={clsx(periodClass, 'font-semibold')}>Periode</th>
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col" className={clsx(cellClass, 'font-semibold')}>
                  <span className="whitespace-nowrap">{REPORT_KEY_LABELS[c.key]}</span>
                  <span className="block text-xs leading-4 font-normal text-[#434655]">{c.caption(periodEnd)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.toReversed().map((row) => {
              const opened = open?.date === row.period.date ? open : null;
              return (
                <React.Fragment key={row.period.date}>
                  <tr className={clsx('border-t border-[#E1E2EB] align-top', opened ? 'bg-[#F8F9FB]' : 'hover:bg-[#F8F9FB]')}>
                    <th scope="row" className={clsx(periodClass, 'font-medium whitespace-nowrap')}>
                      {periodLabel(filter.view, row.period)}
                      {row.period.running && <span className="block text-xs leading-4 font-normal text-[#434655]">berjalan</span>}
                    </th>
                    {COLUMNS.map((c) => (
                      <td key={c.key} className={cellClass}>
                        <CountLink filter={filter} row={row} cell={c.key} open={open} className={mainNumber} />
                        <Details>
                          {c.details?.map((d) => row.entries[d.key].length > 0 && (
                            <CountLink key={d.key} filter={filter} row={row} cell={d.key} open={open} suffix={` ${d.label}`} />
                          ))}
                          {c.koli && row[c.koli] > 0 && <span>{number(row[c.koli])} koli</span>}
                        </Details>
                      </td>
                    ))}
                  </tr>
                  {opened && (
                    <tr className="bg-[#F8F9FB] text-left">
                      <td colSpan={COLUMNS.length + 1} className="px-5 pt-1 pb-5">
                        <RmaList filter={filter} row={row} open={opened} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr className="border-t-2 border-[#C3C5D3] align-top">
                <th scope="row" className={clsx(periodClass, 'font-semibold')}>Total</th>
                {COLUMNS.map((c) => (
                  <td key={c.key} className={cellClass}>
                    <span className={mainNumber}>{isRemaining(c.key) ? '-' : number(totals[c.key])}</span>
                    <Details>
                      {c.details?.map((d) => !isRemaining(d.key) && totals[d.key] > 0 && <span key={d.key}>{number(totals[d.key])} {d.label}</span>)}
                      {c.koli && totals[c.koli] > 0 && <span>{number(totals[c.koli])} koli</span>}
                    </Details>
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {rows.length > 1 && (
        <p className="text-xs text-[#434655]">
          Pending QC, Investigasi, dan Stock Control adalah sisa di {periodEnd}, jadi tidak dijumlahkan.
        </p>
      )}
    </div>
  );
}
