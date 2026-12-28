import React from 'react';
import { Download } from 'lucide-react';
import { parseRegisterRange, type RegisterRange } from '@/services/inbound-register-service';
import { OutboundRegisterService, type OutboundRegisterRow } from '@/services/outbound-register-service';
import { todayInWib } from '@/lib/wib';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Register Outbound — WRMS',
  description: 'Rekap barang retur keluar ke kurir per tanggal, bisa di-export ke Excel',
};

export const dynamic = 'force-dynamic';

const dateTime = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});

const inputClass =
  'h-9 px-3 bg-slate-50 border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]';

async function OutboundRegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const from = typeof params.from === 'string' ? params.from : undefined;
  const to = typeof params.to === 'string' ? params.to : undefined;

  let range: RegisterRange;
  let rangeError: string | null = null;
  try {
    range = parseRegisterRange(from, to);
  } catch (error) {
    rangeError = (error as Error).message;
    range = { from: todayInWib(), to: todayInWib() };
  }

  const rows: OutboundRegisterRow[] = rangeError ? [] : await OutboundRegisterService.getRegister(range);
  const totalKoli = new Set(rows.map((r) => r.koliCode)).size;
  const totalWeight = rows.reduce((sum, r) => sum + (r.weightKg ?? 0), 0);

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Register Outbound</h1>
          <p className="text-xs text-slate-500 mt-1">
            Barang yang sudah diserahkan ke kurir, satu baris per RMA per koli. Tanggal mengikuti WIB.
          </p>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-medium text-slate-600 flex flex-col gap-1">
              Dari tanggal
              <input key={range.from} type="date" name="from" defaultValue={range.from} className={inputClass} />
            </label>
            <label className="text-xs font-medium text-slate-600 flex flex-col gap-1">
              Sampai tanggal
              <input key={range.to} type="date" name="to" defaultValue={range.to} className={inputClass} />
            </label>
            <button type="submit" className="h-9 px-4 rounded-md bg-[#0A66C2] text-white text-xs font-semibold hover:bg-[#004182]">
              Tampilkan
            </button>
          </form>

          {!rangeError && (
            <a
              href={`/api/outbound-handover/register/export?from=${range.from}&to=${range.to}`}
              className="h-9 px-4 rounded-md bg-white border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </a>
          )}
        </div>

        {rangeError && <p role="alert" className="text-xs font-medium text-rose-700">{rangeError}</p>}
      </div>

      <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-x-auto">
        <p className="px-4 py-3 text-xs text-slate-600 border-b border-slate-200">
          <strong className="text-slate-900">{rows.length}</strong> baris ·{' '}
          <strong className="text-slate-900">{totalKoli}</strong> koli ·{' '}
          <strong className="text-slate-900">{totalWeight.toFixed(2)}</strong> kg
        </p>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {['Tanggal', 'No RMA', 'No AWB', 'Koli', 'Berat (kg)', 'Logistik', 'Kurir', 'Penyerah'].map((h) => (
                <th key={h} className="py-2.5 px-4 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="py-2.5 px-4 whitespace-nowrap">{dateTime.format(r.sentAt)}</td>
                <td className="py-2.5 px-4 font-mono">{r.rmaNumber}</td>
                <td className="py-2.5 px-4 font-mono">{r.awb || '-'}</td>
                <td className="py-2.5 px-4 font-mono">{r.boxOrder}</td>
                <td className="py-2.5 px-4">{r.weightKg ?? ''}</td>
                <td className="py-2.5 px-4">{r.logistics}</td>
                <td className="py-2.5 px-4">{r.courierName}</td>
                <td className="py-2.5 px-4">{r.senderName}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-500">
                  Tidak ada barang keluar pada rentang tanggal ini.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default withPageAccess('/outbound-register', OutboundRegisterPage);
