import React from 'react';
import { boxLabel } from '@/constants/koli';
import Link from 'next/link';
import { AlertTriangle, Download } from 'lucide-react';
import {
  countedRows,
  InboundRegisterService,
  parseInboundRegisterFilter,
  type InboundRegisterFilter,
} from '@/services/inbound-register-service';
import {
  countByInboundStatus,
  INBOUND_STATUS_LABELS,
  INBOUND_STATUSES,
  type InboundStatus,
} from '@/lib/inbound-status';
import { todayInWib } from '@/lib/wib';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Register Inbound — WRMS',
  description: 'Rekap barang retur masuk dari kurir per tanggal, bisa di-export ke Excel',
};

export const dynamic = 'force-dynamic';

const dateTime = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});

const formatTime = (date: Date | null) => (date ? dateTime.format(date) : '-');

const STATUS_CLASSES: Record<InboundStatus, string> = {
  AT_INBOUND: 'bg-amber-50 text-amber-800 border-amber-200',
  HANDED_OVER_TO_QC: 'bg-blue-50 text-[#0A66C2] border-blue-200',
  RECEIVED_BY_QC: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  REJECTED_BY_QC: 'bg-rose-50 text-rose-700 border-rose-200',
};

const HEADERS = [
  'Tanggal', 'No RMA', 'No AWB', 'Koli', 'Logistik', 'Kurir', 'Penerima', 'Status', 'Waktu HO ke QC', 'Waktu Diterima QC',
];

const inputClass =
  'h-9 px-3 bg-slate-50 border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]';

async function InboundRegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = new URLSearchParams(
    Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === 'string')
  );

  let filter: InboundRegisterFilter | null = null;
  let filterError: string | null = null;
  try {
    filter = parseInboundRegisterFilter(params);
  } catch (error) {
    filterError = (error as Error).message;
  }

  const [{ all, rows }, pendingCount] = await Promise.all([
    filter ? InboundRegisterService.getRegister(filter) : { all: [], rows: [] },
    InboundRegisterService.countPending(),
  ]);
  const today = todayInWib();
  const range = filter && !filter.pending ? filter.range : { from: today, to: today };
  const status = (filter && !filter.pending && filter.status) || '';
  const showPending = filter?.pending ?? false;
  const counts = countByInboundStatus(countedRows(all));
  const exportQuery = showPending
    ? 'pending=1'
    : new URLSearchParams({ ...range, ...(status ? { status } : {}) }).toString();
  const counted = countedRows(rows);
  const totalKoli = counted.reduce((sum, r) => sum + r.koli, 0);

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Register Inbound</h1>
          <p className="text-xs text-slate-500 mt-1">
            Barang masuk dari kurir, satu baris per kedatangan (RMA + AWB). Tanggal mengikuti WIB, urut dari yang paling awal diterima.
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
            <label className="text-xs font-medium text-slate-600 flex flex-col gap-1">
              Status
              <select key={status} name="status" defaultValue={status} className={inputClass}>
                <option value="">Semua</option>
                {INBOUND_STATUSES.map((s) => (
                  <option key={s} value={s}>{INBOUND_STATUS_LABELS[s]}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="h-9 px-4 rounded-md bg-[#0A66C2] text-white text-xs font-semibold hover:bg-[#004182]">
              Tampilkan
            </button>
          </form>

          {!filterError && (
            <a
              href={`/api/inbound/register/export?${exportQuery}`}
              className="h-9 px-4 rounded-md bg-white border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </a>
          )}
        </div>

        {filterError && <p role="alert" className="text-xs font-medium text-rose-700">{filterError}</p>}
      </div>

      {(pendingCount > 0 || showPending) && (
        <div className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 flex flex-wrap items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            <strong>{pendingCount} paket Pending</strong> dari hari sebelumnya, belum di-HO ke QC.
          </span>
          <Link
            href={showPending ? '/inbound-register' : '/inbound-register?pending=1'}
            className="font-semibold underline"
          >
            {showPending ? 'Kembali ke register hari ini' : 'Lihat paket Pending'}
          </Link>
        </div>
      )}

      <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-x-auto">
        <p className="px-4 py-3 text-xs text-slate-600 border-b border-slate-200">
          {showPending && <strong className="text-slate-900">Paket Pending, semua tanggal: </strong>}
          <strong className="text-slate-900">{counted.length}</strong> paket ·{' '}
          <strong className="text-slate-900">{totalKoli}</strong> koli
          {counted.length < rows.length && ` (${rows.length - counted.length} salah input / belum sampai tidak dihitung)`}
          {!showPending &&
            INBOUND_STATUSES.map((s) => (
              <span key={s} className={`ml-2 inline-block px-2 py-0.5 rounded border font-medium ${STATUS_CLASSES[s]}`}>
                {INBOUND_STATUS_LABELS[s]}: {counts[s]}
              </span>
            ))}
        </p>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {HEADERS.map((h) => (
                <th key={h} className="py-2.5 px-4 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {rows.map((r) => (
              <tr key={r.id} className={r.voided ? 'bg-slate-50 text-slate-400' : 'hover:bg-slate-50'}>
                <td className="py-2.5 px-4 whitespace-nowrap">{dateTime.format(r.receivedAt)}</td>
                <td className="py-2.5 px-4 font-mono">{r.rmaNumber}</td>
                <td className="py-2.5 px-4 font-mono">{r.trackingNumber}</td>
                <td className="py-2.5 px-4">{r.boxIndex ? boxLabel({ ...r, koliCount: r.koli }) : r.koli}</td>
                <td className="py-2.5 px-4">{r.logistics}</td>
                <td className="py-2.5 px-4">{r.driverName || '-'}</td>
                <td className="py-2.5 px-4">{r.receiverName}</td>
                <td className="py-2.5 px-4 whitespace-nowrap">
                  <span className={`inline-block px-2 py-0.5 rounded border font-medium ${STATUS_CLASSES[r.status]}`}>
                    {INBOUND_STATUS_LABELS[r.status]}
                  </span>
                  {r.note && <span className="ml-1.5 font-medium">{r.note}</span>}
                </td>
                <td className="py-2.5 px-4 whitespace-nowrap">{formatTime(r.qcHandoverAt)}</td>
                <td className="py-2.5 px-4 whitespace-nowrap">{formatTime(r.qcReceivedAt)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={HEADERS.length} className="py-8 text-center text-slate-500">
                  {showPending ? 'Tidak ada paket Pending.' : 'Tidak ada barang masuk yang cocok dengan filter ini.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default withPageAccess('/inbound-register', InboundRegisterPage);
