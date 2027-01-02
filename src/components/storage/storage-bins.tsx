import React from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { ChevronDown } from 'lucide-react';
import { GradeBadge, TradeTypeBadge } from '@/components/ui/badge';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';
import { ScBoxEditor } from '@/components/ui/sc-box-editor';
import { BIN_TYPE_LABELS, type BinFilter, type selectBins } from '@/lib/storage';
import type { BinItem, StorageBin } from '@/services/storage-service';
import type { InspectionGrade, TradeType } from '@/types/domain';

/** Font-nya dimuat di halaman Storage. */
const HEADING = 'font-(family-name:--font-storage-heading)';
const MONO = 'font-(family-name:--font-storage-mono)';
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#022448]/40';
const cell = 'py-4.5 px-4 first:pl-6 last:pr-6';
const headCell = 'py-3.5 px-4 first:pl-6 last:pr-6 font-medium whitespace-nowrap';

function pageHref({ q = '', type = '', bin = null }: Partial<BinFilter>): string {
  const query = new URLSearchParams({ ...(q ? { q } : type ? { type } : {}), ...(bin === null ? {} : { bin }) });
  return query.size > 0 ? `/storage?${query}` : '/storage';
}

/** Tautan di halaman ini sendiri: posisi gulirnya tetap, dan tidak dimuat sebelum diklik. */
const StorageLink = (props: React.ComponentProps<typeof Link>) => <Link scroll={false} prefetch={false} {...props} />;

function FilterChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <StorageLink
      href={href}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors',
        FOCUS,
        active ? 'border-[#022448] bg-[#022448] text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900'
      )}
    >
      {children}
    </StorageLink>
  );
}

/** Barang di dalam satu bin. Tanda satu box yang tidak sesuai fisiknya dibetulkan SC di sini (Issue #123). */
function BinContents({ bin, items }: { bin: StorageBin; items: BinItem[] }) {
  if (items.length === 0) return <p className="text-[13px] text-slate-600">Bin ini masih kosong.</p>;
  // Yang sudah diserahkan ke Packer tidak bisa disatukan lagi di rak.
  const canShareBox = (i: BinItem) => i.packingStatus === 'NOT_APPLICABLE' && i.currentGrade !== null;
  return (
    // w-0 min-w-full: di layar sempit isinya digulir sendiri, tidak ikut melebarkan tabel bin sampai kolom Qty terpotong.
    <section aria-label={`Isi ${bin.code}`} className="w-0 min-w-full overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full text-left text-xs text-slate-900">
        <thead className="text-slate-600">
          <tr>
            {['No RMA', 'SKU', 'Nama Produk', 'Qty', 'Box', 'Trade Type', 'Grade', 'Tiket Aktif'].map((h) => (
              <th key={h} scope="col" className="py-2.5 px-3 first:pl-4 last:pr-4 font-medium whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className="border-t border-slate-200 *:py-2.5 *:px-3 *:first:pl-4 *:last:pr-4">
              <td className={clsx(MONO, 'whitespace-nowrap')}>
                <Link href={`/rma/${encodeURIComponent(i.returnOrder.rmaNumber)}`} prefetch={false} className={clsx('font-medium text-[#022448] hover:underline', FOCUS)}>
                  {i.returnOrder.rmaNumber}
                </Link>
                <OriginTag origin={i.origin} />
              </td>
              <td className={clsx(MONO, 'whitespace-nowrap')}>{i.sku}</td>
              <td className="min-w-40">{i.productName}</td>
              <td>{i.quantity}<PcsNote item={i} /></td>
              <td>
                <ScBoxEditor
                  itemId={i.id}
                  rmaNumber={i.returnOrder.rmaNumber}
                  box={i.box}
                  disabled={!canShareBox(i)}
                  options={items
                    .filter((o) => canShareBox(o) && o.returnOrder.rmaNumber !== i.returnOrder.rmaNumber)
                    .map((o) => ({ id: o.id, rmaNumber: o.returnOrder.rmaNumber, origin: o.origin }))}
                />
              </td>
              <td><TradeTypeBadge type={i.tradeType as TradeType} /></td>
              <td className="whitespace-nowrap"><GradeBadge grade={i.currentGrade as InspectionGrade | null} /></td>
              <td className={clsx(MONO, 'whitespace-nowrap')}>{i.instructions[0]?.ticketNumber ?? '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Semua bin storage dalam satu tabel (Issue #143). */
export function StorageBins({ filter, selection, contents }: {
  filter: BinFilter;
  selection: ReturnType<typeof selectBins<StorageBin>>;
  /** Isi bin yang sedang dibuka. */
  contents: BinItem[];
}) {
  const { q } = filter;
  const { types, active, listed, opened } = selection;

  return (
    <div className="space-y-5">
      <nav aria-label="Filter storage" className="flex flex-wrap gap-2">
        <FilterChip href={pageHref({})} active={!q && !active}>Semua · {types.reduce((n, t) => n + t.binCount, 0)} bin</FilterChip>
        {types.map((t) => (
          <FilterChip key={t.binType} href={pageHref({ type: t.binType })} active={active?.binType === t.binType}>{t.label} · {t.occupied}</FilterChip>
        ))}
      </nav>

      <section aria-labelledby="bin-title" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 px-6 py-4">
          <h2 id="bin-title" className={clsx(HEADING, 'text-lg leading-6.5 font-semibold text-slate-900')}>
            {q ? `Hasil “${q}”` : (active?.label ?? 'Semua storage')}
          </h2>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums text-slate-600">
            {listed.length} bin · {listed.reduce((n, b) => n + b.currentOccupancy, 0)} qty
          </span>
          {q && (
            <StorageLink href={pageHref({})} className={clsx('ml-auto text-xs font-medium text-[#022448] hover:underline', FOCUS)}>
              Hapus pencarian
            </StorageLink>
          )}
        </div>
        <div className="overflow-x-auto border-t border-slate-200">
          <table className="w-full text-left text-sm text-slate-900">
            <thead className="bg-slate-100 text-xs text-slate-600">
              <tr>
                {['Kode Bin', 'Tipe Bin', 'Label', 'Zona-Rak-Level'].map((h) => <th key={h} scope="col" className={headCell}>{h}</th>)}
                <th scope="col" className={clsx(headCell, 'text-right')}>Qty tersimpan</th>
              </tr>
            </thead>
            <tbody>
              {listed.map((b) => {
                const isOpen = b.id === opened?.id;
                // Hasil pencarian yang terbuka sendiri hanya bisa ditutup kalau alamatnya menyebut bahwa itu disengaja.
                const closed = q ? '' : null;
                return (
                  <React.Fragment key={b.id}>
                    <tr className={clsx('border-t border-slate-200', isOpen ? 'bg-slate-50' : 'hover:bg-slate-50')}>
                      <td className={clsx(cell, 'whitespace-nowrap')}>
                        <StorageLink
                          href={pageHref({ q, type: active?.binType, bin: isOpen ? closed : b.code })}
                          aria-expanded={isOpen}
                          className={clsx(MONO, FOCUS, 'inline-flex items-center gap-1.5 rounded-xs text-[13px] font-semibold text-[#022448] hover:underline')}
                        >
                          {b.code}
                          <ChevronDown aria-hidden className={clsx('w-3.5 h-3.5 text-slate-400 transition-transform', isOpen && 'rotate-180')} />
                        </StorageLink>
                      </td>
                      <td className={cell}>
                        <span className="inline-flex rounded-full bg-[#EBF1FF] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[#022448]">
                          {BIN_TYPE_LABELS[b.binType] ?? b.binType}
                        </span>
                      </td>
                      <td className={cell}>{b.label}</td>
                      <td className={cell}>
                        <span className={clsx(MONO, 'text-[13px] text-slate-600')}>{b.zone !== null ? `${b.zone}-${b.rack}-${b.level}` : '-'}</span>
                      </td>
                      <td className={clsx(cell, 'text-right tabular-nums', b.currentOccupancy > 0 ? 'font-semibold' : 'text-slate-500')}>
                        {b.currentOccupancy}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50">
                        <td colSpan={5} className="px-6 pb-5">
                          <BinContents bin={b} items={contents} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {listed.length === 0 && (
                <tr className="border-t border-slate-200">
                  <td colSpan={5} className="px-6 py-10 text-center text-slate-600">
                    {q ? `Tidak ada bin storage dengan kode “${q}”.` : 'Belum ada bin storage.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
