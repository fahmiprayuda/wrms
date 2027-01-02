'use client';

import React from 'react';
import Form from 'next/form';
import Link from 'next/link';
import { clsx } from 'clsx';
import { ArrowRight, Search } from 'lucide-react';
import { BoxTag } from '@/components/ui/box-cell';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';
import { ALL_STOCK, isAllSelected, toggleAll, toggleItem, URGENT } from '@/lib/rl-selection';
import { BIN_TYPE_LABELS } from '@/lib/storage';
import type { StockPage } from '@/services/rl-instruction-service';
import { useInstructionSelection } from './instruction-selection';
import { fieldClass } from './ticket-table';

const card = 'rounded-lg bg-white border border-slate-200 shadow-2xs';
const DAY_MS = 24 * 60 * 60 * 1000;
const ageLabel = (iso: string | null) => (iso ? `${Math.floor((Date.now() - Date.parse(iso)) / DAY_MS)} hari` : '-');
const NAMED_RMAS = 6;

const viewLabel = (view: string) => (view === ALL_STOCK ? 'Semua stok' : view === URGENT ? 'Butuh instruksi' : BIN_TYPE_LABELS[view]);

/** Langkah 1: RL mencari barang di stok gudang dan mencentang yang akan diberi instruksi (Issue #141). */
export function StockPicker({ stock, query, view, canManage }: {
  stock: StockPage;
  query: string;
  view: string;
  canManage: boolean;
}) {
  const { selected, setSelected, clear } = useInstructionSelection();
  const { rows, counts } = stock;
  const views = [ALL_STOCK, ...Object.keys(BIN_TYPE_LABELS).filter((type) => counts[type]), URGENT];
  // Storage yang sedang dibuka tetap tampil walaupun barangnya baru saja habis.
  if (!views.includes(view)) views.splice(-1, 0, view);

  const pageHref = (page: number) =>
    `/reverse-logistic?${new URLSearchParams({ ...(query ? { q: query } : { show: view }), page: String(page) })}`;
  const rmas = [...new Set([...selected.values()].map((i) => i.rmaNumber))];

  return (
    <div className="space-y-4">
      <div className={clsx(card, 'p-4 space-y-3')}>
        <Form key={query} action="/reverse-logistic" scroll={false} className="flex flex-wrap items-center gap-2">
          <input
            name="q"
            defaultValue={query}
            minLength={3}
            placeholder="No RMA atau AWB (min. 3 karakter)"
            aria-label="Cari No RMA atau AWB"
            className={clsx(fieldClass, 'w-72')}
          />
          <button type="submit" className="h-9 px-4 rounded-md bg-white border border-slate-300 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50">
            <Search className="w-3.5 h-3.5" /> Cari
          </button>
          {query && (
            <span className="text-xs text-slate-600">
              {stock.total} barang cocok dengan &quot;{query}&quot; di semua posisi.{' '}
              <Link href="/reverse-logistic" scroll={false} className="font-semibold text-[#0A66C2] hover:underline">Hapus pencarian</Link>
            </span>
          )}
        </Form>
        <nav aria-label="Filter storage" className="flex flex-wrap gap-1.5 text-xs font-semibold">
          {views.map((key) => {
            const active = !query && key === view;
            return (
              <Link
                key={key}
                href={`/reverse-logistic?show=${key}`}
                scroll={false}
                aria-current={active ? 'page' : undefined}
                className={clsx(
                  'px-3 py-1.5 rounded-md border',
                  active
                    ? 'bg-[#0A66C2] border-[#0A66C2] text-white'
                    : key === URGENT && counts[URGENT] > 0
                      ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                )}
              >
                {viewLabel(key)} ({counts[key] ?? 0})
              </Link>
            );
          })}
        </nav>
        {!query && view === URGENT && (
          <p className="text-xs text-slate-500">Barang di Packer atau Outbound yang belum punya instruksi, dan barang yang tiketnya ditolak SC.</p>
        )}
      </div>

      <div className={clsx(card, 'overflow-x-auto')}>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {canManage && (
                <th className="py-2.5 px-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua yang tampil"
                    disabled={rows.every((r) => r.ineligibleReason)}
                    checked={isAllSelected(selected, rows)}
                    onChange={() => setSelected(toggleAll(selected, rows))}
                  />
                </th>
              )}
              {['RMA / AWB', 'Barang', 'Qty', 'Posisi', 'Umur', 'Keterangan'].map((h) => (
                <th key={h} className="py-2.5 px-3 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {rows.map((item) => {
              const checked = selected.has(item.returnItemId);
              return (
                <tr key={item.returnItemId} className={clsx(item.ineligibleReason && 'text-slate-400', checked && 'bg-[#EBF4FC]')}>
                  {canManage && (
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        aria-label={`Pilih ${item.rmaNumber} ${item.sku}`}
                        disabled={Boolean(item.ineligibleReason) && !checked}
                        checked={checked}
                        onChange={() => setSelected(toggleItem(selected, item, rows))}
                      />
                    </td>
                  )}
                  <td className="py-2.5 px-3 font-mono">
                    {item.rmaNumber}
                    <BoxTag box={item.box} rmaNumber={item.rmaNumber} inline />
                    <OriginTag origin={item.origin} />
                    <div className="text-slate-500">{item.trackingNumber}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    {item.productName}
                    <div className="text-slate-500">{item.sku}</div>
                  </td>
                  <td className="py-2.5 px-3">{item.quantity}<PcsNote item={item} /></td>
                  <td className="py-2.5 px-3">
                    {item.storage ?? item.location}
                    {item.storage && <div className="font-mono text-slate-500">{item.location}</div>}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">{ageLabel(item.receivedAt)}</td>
                  <td className="py-2.5 px-3">
                    {item.ineligibleReason ?? (item.rejectReason ? `Ditolak SC: ${item.rejectReason}` : '-')}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={canManage ? 7 : 6} className="py-8 text-center text-slate-500">
                  {query
                    ? 'Tidak ditemukan.'
                    : view === URGENT
                      ? 'Tidak ada barang yang menunggu instruksi.'
                      : 'Tidak ada barang di storage ini yang belum punya instruksi.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {stock.pageCount > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs">
            {stock.page > 1 ? <Link href={pageHref(stock.page - 1)} className="text-[#0A66C2] font-semibold">← Sebelumnya</Link> : <span />}
            <span className="text-slate-500">Halaman {stock.page} dari {stock.pageCount} · {stock.total} barang</span>
            {stock.page < stock.pageCount ? <Link href={pageHref(stock.page + 1)} className="text-[#0A66C2] font-semibold">Berikutnya →</Link> : <span />}
          </div>
        )}
      </div>

      {canManage && selected.size > 0 && (
        <div
          data-sticky-panel
          role="region"
          aria-label="Barang dipilih"
          className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-white border border-[#0A66C2] shadow-lg text-xs"
        >
          <p className="text-slate-600">
            <strong className="text-slate-900">{selected.size} barang dipilih</strong>
            <span className="font-mono"> · {rmas.slice(0, NAMED_RMAS).join(', ')}</span>
            {rmas.length > NAMED_RMAS && ` dan ${rmas.length - NAMED_RMAS} RMA lain`}
          </p>
          <div className="flex items-center gap-4">
            <button type="button" className="text-slate-500 underline" onClick={clear}>Kosongkan pilihan</button>
            <Link
              href="/reverse-logistic/preview"
              className="h-9 px-4 rounded-md bg-[#0A66C2] text-white font-semibold inline-flex items-center gap-1.5 hover:bg-[#004182]"
            >
              Lanjut ke Preview <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
