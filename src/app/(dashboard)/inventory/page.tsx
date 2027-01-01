import React from 'react';
import Link from 'next/link';
import { INCOMPLETE_ITEM_LABEL } from '@/lib/item-completion';
import { GradeBadge, TradeTypeBadge } from '@/components/ui/badge';
import { InventoryService } from '@/services/inventory-service';
import { POSITION_STAGES } from '@/lib/item-position';
import type { InspectionGrade, TradeType } from '@/types/domain';
import { withPageAccess } from '@/components/ui/page-access';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';

export const metadata = {
  title: 'Inventory Barang — WRMS',
  description: 'Semua barang yang masih di gudang beserta posisinya',
};

export const dynamic = 'force-dynamic';

const inputClass =
  'h-9 px-3 bg-slate-50 border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]';

async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const read = (key: string) => (typeof params[key] === 'string' ? (params[key] as string) : '');
  const filter = { q: read('q').trim(), stage: read('stage'), tradeType: read('tradeType') };

  const { rows, total, totalQty, page, pageCount } = await InventoryService.getInventory({
    query: filter.q,
    stage: filter.stage,
    tradeType: filter.tradeType,
    page: Number(read('page')),
  });

  const pageHref = (target: number) => {
    const query = new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
    query.set('page', String(target));
    return `/inventory?${query}`;
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Inventory Barang</h1>
          <p className="text-xs text-slate-500 mt-1">
            Semua barang yang masih di gudang, paling lama mengendap di atas. Isi per bin ada di{' '}
            <Link href="/storage" className="text-[#0A66C2] font-semibold hover:underline">Storage</Link>.
          </p>
        </div>
        <form method="get" key={JSON.stringify(filter)} className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-600 flex flex-col gap-1">
            Cari
            <input name="q" defaultValue={filter.q} placeholder="No RMA, AWB, SKU, produk" className={`${inputClass} w-64`} />
          </label>
          <label className="text-xs font-medium text-slate-600 flex flex-col gap-1">
            Posisi
            <select name="stage" defaultValue={filter.stage} className={inputClass}>
              <option value="">Semua</option>
              {Object.entries(POSITION_STAGES)
                .filter(([value]) => value !== 'LOST')
                .map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600 flex flex-col gap-1">
            Trade type
            <select name="tradeType" defaultValue={filter.tradeType} className={inputClass}>
              <option value="">Semua</option>
              <option value="TD">TD</option>
              <option value="TC">TC</option>
              <option value="CC">CC</option>
            </select>
          </label>
          <button type="submit" className="h-9 px-4 rounded-md bg-[#0A66C2] text-white text-xs font-semibold hover:bg-[#004182]">
            Tampilkan
          </button>
        </form>
      </div>

      <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-x-auto">
        <p className="px-4 py-3 text-xs text-slate-600 border-b border-slate-200">
          <strong className="text-slate-900">{total}</strong> barang ·{' '}
          <strong className="text-slate-900">{totalQty}</strong> qty
        </p>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {['No RMA', 'AWB', 'SKU', 'Nama Produk', 'Qty', 'Trade Type', 'Grade', 'Posisi', 'Lama (hari)', 'Tiket Aktif'].map((h) => (
                <th key={h} className="py-2.5 px-4 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                  <Link href={`/rma/${encodeURIComponent(r.rmaNumber)}`} className="text-[#0A66C2] hover:underline">
                    {r.rmaNumber}
                  </Link>
                  <OriginTag origin={r.origin} />
                </td>
                <td className="py-2.5 px-4 font-mono">{r.awb || '-'}</td>
                <td className="py-2.5 px-4 font-mono">{r.sku ?? '-'}</td>
                <td className="py-2.5 px-4">
                  {r.productName ?? (
                    <span className="inline-flex px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-medium">
                      {INCOMPLETE_ITEM_LABEL}
                    </span>
                  )}
                </td>
                <td className="py-2.5 px-4">
                  {r.quantity ?? '-'}
                  {r.quantity !== null && <PcsNote item={r} />}
                </td>
                <td className="py-2.5 px-4">{r.tradeType ? <TradeTypeBadge type={r.tradeType as TradeType} /> : '-'}</td>
                <td className="py-2.5 px-4"><GradeBadge grade={r.grade as InspectionGrade | null} /></td>
                <td className="py-2.5 px-4 font-medium">{r.position.label}</td>
                <td className="py-2.5 px-4 font-mono">{r.days}</td>
                <td className="py-2.5 px-4 font-mono">{r.ticketNumber ?? '-'}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={10} className="py-8 text-center text-slate-500">Tidak ada barang yang cocok.</td>
              </tr>
            )}
          </tbody>
        </table>
        {pageCount > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs">
            {page > 1 ? <Link href={pageHref(page - 1)} className="text-[#0A66C2] font-semibold">← Sebelumnya</Link> : <span />}
            <span className="text-slate-500">Halaman {page} dari {pageCount}</span>
            {page < pageCount ? <Link href={pageHref(page + 1)} className="text-[#0A66C2] font-semibold">Berikutnya →</Link> : <span />}
          </div>
        )}
      </div>
    </div>
  );
}

export default withPageAccess('/inventory', InventoryPage);
