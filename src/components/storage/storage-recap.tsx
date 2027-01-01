import React from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { Download } from 'lucide-react';
import { BoxTag } from '@/components/ui/box-cell';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';
import { STAY_VIEW_LABELS, STAY_VIEWS, stayQuery, type StayFilter } from '@/lib/stock-control';
import { RECAP_HEADERS } from '@/lib/stock-control-xlsx';
import type { Recap } from '@/services/stock-control-service';

const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
const inputClass =
  'h-9 px-3 bg-slate-50 border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]';
const card = 'rounded-lg bg-white border border-slate-200 shadow-2xs';

function pageHref(filter: StayFilter, page?: number) {
  const query = stayQuery(filter);
  query.set('tab', 'rekap');
  if (page) query.set('page', String(page));
  return `/storage?${query}`;
}

/** Riwayat barang masuk dan keluar Stock Control (Issue #121). */
export function StorageRecap({ filter, recap, error }: { filter: StayFilter; recap: Recap | null; error: string | null }) {
  const dateLabel = filter.view === 'OUT' ? 'Keluar' : 'Masuk';
  return (
    <>
      <div className={clsx(card, 'p-5 space-y-4')}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <form method="get" key={JSON.stringify(filter)} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="tab" value="rekap" />
            <input type="hidden" name="view" value={filter.view} />
            <label className="text-xs font-medium text-slate-600 flex flex-col gap-1">
              Cari
              <input name="q" defaultValue={filter.q} placeholder="No RMA, Order ID, SKU, produk" className={clsx(inputClass, 'w-64')} />
            </label>
            <label className="text-xs font-medium text-slate-600 flex flex-col gap-1">
              {dateLabel} dari tanggal
              <input type="date" name="from" defaultValue={filter.from} className={inputClass} />
            </label>
            <label className="text-xs font-medium text-slate-600 flex flex-col gap-1">
              Sampai tanggal
              <input type="date" name="to" defaultValue={filter.to} className={inputClass} />
            </label>
            <button type="submit" className="h-9 px-4 rounded-md bg-[#0A66C2] text-white text-xs font-semibold hover:bg-[#004182]">
              Tampilkan
            </button>
          </form>
          {recap && (
            <a
              href={`/api/storage/recap/export?${stayQuery(filter)}`}
              className="h-9 px-4 rounded-md bg-white border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </a>
          )}
        </div>
        {error && <p role="alert" className="text-xs font-medium text-rose-700">{error}</p>}
      </div>

      {recap && (
        <div className={card}>
          <nav aria-label="Status barang" className="flex flex-wrap gap-2 px-4 py-3 border-b border-slate-200 text-xs font-semibold">
            {STAY_VIEWS.map((view) => (
              <Link
                key={view}
                href={pageHref({ ...filter, view })}
                aria-current={view === filter.view ? 'page' : undefined}
                className={clsx(
                  'px-3 py-1.5 rounded-md border',
                  view === filter.view ? 'bg-[#0A66C2] border-[#0A66C2] text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                )}
              >
                {STAY_VIEW_LABELS[view]} ({recap.counts[view]})
              </Link>
            ))}
          </nav>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  {RECAP_HEADERS.map((h) => <th key={h} className="py-2.5 px-2 font-semibold whitespace-nowrap">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {recap.rows.map((r) => (
                  <tr key={r.id} className={clsx('align-top', r.exitedAt ? 'bg-slate-50/60 text-slate-600' : 'hover:bg-slate-50')}>
                    <td className="py-2.5 px-2 font-mono whitespace-nowrap">
                      <Link href={`/rma/${encodeURIComponent(r.rmaNumber)}`} className="text-[#0A66C2] hover:underline">{r.rmaNumber}</Link>
                      <OriginTag origin={r.origin} />
                      <BoxTag box={r.box} rmaNumber={r.rmaNumber} />
                    </td>
                    <td className="py-2.5 px-2 font-mono">{r.orderItemId || '-'}</td>
                    <td className="py-2.5 px-2 min-w-40">
                      {r.productName}
                      <div className="font-mono text-[10px] text-slate-500">{r.sku}</div>
                    </td>
                    <td className="py-2.5 px-2">{r.quantity}<PcsNote item={r} /></td>
                    <td className="py-2.5 px-2 min-w-28">{r.storage}</td>
                    <td className="py-2.5 px-2">{dateTime.format(r.enteredAt)}</td>
                    <td className="py-2.5 px-2">{r.picIn || '-'}</td>
                    <td className="py-2.5 px-2">{r.exitedAt ? dateTime.format(r.exitedAt) : '-'}</td>
                    <td className="py-2.5 px-2">{r.picOut || '-'}</td>
                    <td className={clsx('py-2.5 px-2', !r.exitedAt && 'font-semibold text-emerald-700')}>{r.note}</td>
                  </tr>
                ))}
                {recap.rows.length === 0 && (
                  <tr>
                    <td colSpan={RECAP_HEADERS.length} className="py-8 text-center text-slate-500">Tidak ada barang yang cocok.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {recap.pageCount > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs">
              {recap.page > 1 ? <Link href={pageHref(filter, recap.page - 1)} className="text-[#0A66C2] font-semibold">← Sebelumnya</Link> : <span />}
              <span className="text-slate-500">Halaman {recap.page} dari {recap.pageCount}</span>
              {recap.page < recap.pageCount ? <Link href={pageHref(filter, recap.page + 1)} className="text-[#0A66C2] font-semibold">Berikutnya →</Link> : <span />}
            </div>
          )}
        </div>
      )}
    </>
  );
}
