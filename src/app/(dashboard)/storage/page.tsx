import React from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { clsx } from 'clsx';
import { GradeBadge, TradeTypeBadge } from '@/components/ui/badge';
import { StorageService } from '@/services/storage-service';
import { NEARLY_FULL_PERCENT, occupancyPercent, summarizeByType } from '@/lib/storage';
import type { InspectionGrade, TradeType } from '@/types/domain';

export const metadata = {
  title: 'Storage — WRMS',
  description: 'Okupansi per tipe bin, daftar bin, dan isi bin',
};

export const dynamic = 'force-dynamic';

const barColor = (percent: number) =>
  percent >= NEARLY_FULL_PERCENT ? 'bg-rose-500' : percent >= 50 ? 'bg-amber-500' : 'bg-[#0A66C2]';

function Meter({ percent }: { percent: number }) {
  return (
    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
      <div className={clsx('h-full rounded-full', barColor(percent))} style={{ width: `${Math.min(percent, 100)}%` }} />
    </div>
  );
}

const card = 'rounded-lg bg-white border border-slate-200 shadow-2xs';

export default async function StoragePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const read = (key: string) => (typeof params[key] === 'string' ? (params[key] as string).trim() : '');
  const q = read('q').toLowerCase();

  const bins = await StorageService.getBins();
  const summaries = summarizeByType(bins);

  const matches = q ? bins.filter((b) => b.code.toLowerCase().includes(q)) : [];
  const exact = matches.find((b) => b.code.toLowerCase() === q) ?? (matches.length === 1 ? matches[0] : undefined);
  const selectedBin = q ? exact : bins.find((b) => b.code === read('bin'));
  const selectedType = selectedBin?.binType ?? read('type');
  const listed = q ? matches : bins.filter((b) => b.binType === selectedType);
  const contents = selectedBin ? await StorageService.getBinContents(selectedBin.id) : [];

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className={clsx(card, 'p-5 flex flex-wrap items-end justify-between gap-3')}>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Storage</h1>
          <p className="text-xs text-slate-500 mt-1">Pilih tipe bin, lalu bin, untuk melihat isinya.</p>
        </div>
        <form method="get" className="flex items-center gap-2">
          <input
            key={q}
            name="q"
            defaultValue={read('q')}
            placeholder="Cari kode bin..."
            aria-label="Cari kode bin"
            className="h-9 w-56 px-3 bg-slate-50 border border-slate-300 rounded-md text-xs focus:outline-none focus:border-[#0A66C2]"
          />
          <button type="submit" className="h-9 px-4 rounded-md bg-[#0A66C2] text-white text-xs font-semibold inline-flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5" />
            Cari
          </button>
        </form>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {summaries.map((s) => (
          <Link
            key={s.binType}
            href={`/storage?type=${s.binType}`}
            className={clsx(card, 'p-4 space-y-2 hover:border-slate-300', s.binType === selectedType && 'border-[#0A66C2] ring-2 ring-[#0A66C2]/15')}
          >
            <div className="flex justify-between text-xs">
              <span className="font-bold text-slate-900">{s.label}</span>
              <span className="text-slate-500">{s.binCount} bin</span>
            </div>
            <Meter percent={s.percent} />
            <p className="text-xs font-mono text-slate-700">
              {s.occupied}/{s.capacity} ({s.percent}%)
            </p>
            <p className={clsx('text-[11px]', s.nearlyFull > 0 ? 'text-rose-700 font-semibold' : 'text-slate-400')}>
              {s.nearlyFull} bin hampir penuh (≥ {NEARLY_FULL_PERCENT}%)
            </p>
          </Link>
        ))}
      </div>

      {q && matches.length === 0 && (
        <p role="alert" className="text-xs font-medium text-rose-700">Tidak ada bin dengan kode &quot;{read('q')}&quot;.</p>
      )}

      {listed.length > 0 && (
        <div className={clsx(card, 'overflow-x-auto')}>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                {['Kode Bin', 'Label', 'Zona-Rak-Level', 'Terisi', 'Okupansi'].map((h) => (
                  <th key={h} className="py-2.5 px-4 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {listed.map((b) => {
                const percent = occupancyPercent(b.currentOccupancy, b.capacity);
                return (
                  <tr key={b.id} className={b.id === selectedBin?.id ? 'bg-[#EBF4FC]' : 'hover:bg-slate-50'}>
                    <td className="py-2.5 px-4 font-mono font-bold">
                      <Link href={`/storage?type=${b.binType}&bin=${encodeURIComponent(b.code)}`} className="text-[#0A66C2] hover:underline">
                        {b.code}
                      </Link>
                    </td>
                    <td className="py-2.5 px-4">{b.label}</td>
                    <td className="py-2.5 px-4 font-mono">
                      {b.zone != null ? `${b.zone}-${b.rack}-${b.level}` : '-'}
                    </td>
                    <td className="py-2.5 px-4 font-mono">{b.currentOccupancy}/{b.capacity}</td>
                    <td className="py-2.5 px-4 w-56">
                      <div className="flex items-center gap-2">
                        <Meter percent={percent} />
                        <span className="font-mono w-10 text-right">{percent}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selectedBin && (
        <div className={clsx(card, 'overflow-x-auto')}>
          <p className="px-4 py-3 text-xs text-slate-600 border-b border-slate-200">
            Isi <strong className="font-mono text-slate-900">{selectedBin.code}</strong> ·{' '}
            <strong className="text-slate-900">{contents.length}</strong> barang
          </p>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                {['No RMA', 'SKU', 'Nama Produk', 'Qty', 'Trade Type', 'Grade', 'Tiket Aktif'].map((h) => (
                  <th key={h} className="py-2.5 px-4 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {contents.map((i) => (
                <tr key={i.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono">
                    <Link href={`/rma/${encodeURIComponent(i.returnOrder.rmaNumber)}`} className="text-[#0A66C2] hover:underline">
                      {i.returnOrder.rmaNumber}
                    </Link>
                  </td>
                  <td className="py-2.5 px-4 font-mono">{i.sku}</td>
                  <td className="py-2.5 px-4">{i.productName}</td>
                  <td className="py-2.5 px-4">{i.quantity}</td>
                  <td className="py-2.5 px-4"><TradeTypeBadge type={i.tradeType as TradeType} /></td>
                  <td className="py-2.5 px-4"><GradeBadge grade={i.currentGrade as InspectionGrade | null} /></td>
                  <td className="py-2.5 px-4 font-mono">{i.instructions[0]?.ticketNumber ?? '-'}</td>
                </tr>
              ))}
              {contents.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">Bin ini masih kosong.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
