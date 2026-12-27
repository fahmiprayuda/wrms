import React from 'react';
import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { parseInspectedRange } from '@/lib/qc-result';
import { QcResultService } from '@/services/qc-result-service';
import { QcResultsTable } from '@/components/inspection/qc-results-table';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'QC Result — WRMS',
  description: 'Arsip hasil pemeriksaan QC barang retur: cari, ubah, dan cetak slip',
};

export const dynamic = 'force-dynamic';

const inputClass =
  'h-9 px-3 bg-slate-50 border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]';
const labelClass = 'text-xs font-medium text-slate-600 flex flex-col gap-1';

function rangeError(from: string, to: string): string {
  try {
    parseInspectedRange(from, to);
    return '';
  } catch (error) {
    return (error as Error).message;
  }
}

async function QcResultsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const read = (key: string) => (typeof params[key] === 'string' ? (params[key] as string).trim() : '');
  const filter = { q: read('q'), category: read('category'), action: read('action'), from: read('from'), to: read('to') };

  const error = rangeError(filter.from, filter.to);
  const [result, qcOptions] = await Promise.all([
    error
      ? { rows: [], total: 0, page: 1, pageCount: 1 }
      : QcResultService.getResults({ ...filter, query: filter.q, page: Number(read('page')) }),
    // Opsi nonaktif tetap bisa difilter karena masih dipakai hasil lama.
    prisma.qcConfigOption.findMany({ orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }] }),
  ]);
  const { rows, total, page, pageCount } = result;

  const pageHref = (target: number) => {
    const query = new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
    query.set('page', String(target));
    return `/qc-results?${query}`;
  };
  const optionsOf = (type: 'CATEGORY' | 'ACTION') =>
    qcOptions
      .filter((o) => o.optionType === type)
      .map((o) => (
        <option key={o.id} value={o.code}>
          {o.label}
          {o.isActive ? '' : ' (nonaktif)'}
        </option>
      ));

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">QC Result</h1>
          <p className="text-xs text-slate-500 mt-1">
            Hasil QC terbaru per barang per kedatangan. Hasil bisa diubah sampai barang diserahkan ke Stock Control atau Packer.
          </p>
        </div>
        <form method="get" key={JSON.stringify(filter)} className="flex flex-wrap items-end gap-3">
          <label className={labelClass}>
            Cari
            <input name="q" defaultValue={filter.q} placeholder="No RMA, AWB, Order ID, produk, SKU, petugas" className={`${inputClass} w-72`} />
          </label>
          <label className={labelClass}>
            Storage
            <select name="category" defaultValue={filter.category} className={inputClass}>
              <option value="">Semua</option>
              {optionsOf('CATEGORY')}
            </select>
          </label>
          <label className={labelClass}>
            Action
            <select name="action" defaultValue={filter.action} className={inputClass}>
              <option value="">Semua</option>
              {optionsOf('ACTION')}
            </select>
          </label>
          <label className={labelClass}>
            Dari tanggal
            <input type="date" name="from" defaultValue={filter.from} className={inputClass} />
          </label>
          <label className={labelClass}>
            Sampai tanggal
            <input type="date" name="to" defaultValue={filter.to} className={inputClass} />
          </label>
          <button type="submit" className="h-9 px-4 rounded-md bg-[#0A66C2] text-white text-xs font-semibold hover:bg-[#004182]">
            Tampilkan
          </button>
          {Object.values(filter).some(Boolean) && (
            <Link href="/qc-results" className="h-9 inline-flex items-center text-xs font-semibold text-[#0A66C2] hover:underline">
              Reset
            </Link>
          )}
        </form>
        {error && <p role="alert" className="text-xs font-medium text-rose-700">{error}</p>}
      </div>

      <p className="text-xs text-slate-600">
        <strong className="text-slate-900">{total}</strong> hasil QC
      </p>
      <QcResultsTable records={rows} />

      {pageCount > 1 && (
        <nav aria-label="Halaman" className="flex items-center justify-between text-xs">
          {page > 1 ? <Link href={pageHref(page - 1)} className="text-[#0A66C2] font-semibold">← Sebelumnya</Link> : <span />}
          <span className="text-slate-500">Halaman {page} dari {pageCount}</span>
          {page < pageCount ? <Link href={pageHref(page + 1)} className="text-[#0A66C2] font-semibold">Berikutnya →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}

export default withPageAccess('/qc-results', QcResultsPage);
