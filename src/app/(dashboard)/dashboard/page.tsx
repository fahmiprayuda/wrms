import React from 'react';
import Link from 'next/link';
import { Meter } from '@/components/ui/meter';
import { DashboardService } from '@/services/dashboard-service';

export const dynamic = 'force-dynamic';

const card = 'rounded-lg bg-white border border-slate-200 shadow-2xs';

function StatCard({ title, value, unit, detail, href }: {
  title: string;
  value: number;
  unit: string;
  detail: string;
  href: string;
}) {
  return (
    <Link href={href} className={`${card} p-4 block hover:border-[#0A66C2] transition-colors`}>
      <h2 className="text-xs font-semibold text-slate-600">{title}</h2>
      <p className="mt-2 flex items-baseline gap-1.5">
        <span className="text-2xl font-bold text-slate-900">{value}</span>
        <span className="text-xs text-slate-500">{unit}</span>
      </p>
      <p className="mt-1 text-[11px] text-slate-500">{detail}</p>
    </Link>
  );
}

export default async function DashboardPage() {
  const { today, arrivals, flow, qcProgress, storage } = await DashboardService.getDaily();
  const { merchant, customer, other } = flow.shipOut;
  const qcDone = qcProgress.reduce((n, p) => n + p.done, 0);
  const dateLabel = new Date(`${today}T00:00:00Z`).toLocaleDateString('id-ID', { dateStyle: 'full', timeZone: 'UTC' });

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className={`${card} p-5 flex flex-wrap items-baseline justify-between gap-2`}>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Warehouse Control Dashboard</h1>
        <p className="text-xs text-slate-500">{dateLabel}</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Datang Hari Ini"
          value={arrivals.rma}
          unit="RMA"
          detail={`${arrivals.koli} koli`}
          href="/inbound-register"
        />
        <StatCard
          title="Sedang di QC"
          value={flow.inQc}
          unit="barang"
          detail="Belum selesai diproses QC"
          href="/inventory?stage=QC"
        />
        <StatCard
          title="Akan Masuk Gudang"
          value={flow.waitingSc + flow.waitingPutaway}
          unit="barang"
          detail={`Menunggu SC ${flow.waitingSc} · Menunggu putaway ${flow.waitingPutaway}`}
          href="/disposition"
        />
        <StatCard
          title="Akan Dikirim Keluar"
          value={merchant + customer + other}
          unit="barang"
          detail={`Merchant ${merchant} · Customer ${customer}${other > 0 ? ` · Lainnya ${other}` : ''}`}
          href="/outbound"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <section className={`${card} p-5 space-y-3`}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Progress QC Hari Ini</h2>
            <span className="text-xs text-slate-500">
              {qcProgress.length} petugas · {qcDone} selesai
            </span>
          </div>
          {qcProgress.length === 0 ? (
            <p className="text-xs text-slate-500">Belum ada petugas QC aktif.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-xs">
              {qcProgress.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/qc-results?${new URLSearchParams({ q: p.name, from: today, to: today })}`}
                    className="py-2 flex items-center justify-between gap-3 text-slate-800 hover:text-[#0A66C2]"
                  >
                    <span className="truncate">{p.name}</span>
                    <span className="shrink-0">
                      <strong>{p.done}</strong> barang
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={`${card} p-5 space-y-3 lg:col-span-2`}>
          <h2 className="text-sm font-bold text-slate-900">Kapasitas Gudang</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
            {storage.map((s) => (
              <Link key={s.binType} href={`/storage?type=${s.binType}`} className="space-y-1.5 text-xs hover:text-[#0A66C2]">
                <span className="flex justify-between gap-2">
                  <span className="font-medium">{s.label}</span>
                  <span className="text-slate-500">
                    {s.occupied}/{s.capacity} ({s.percent}%)
                  </span>
                </span>
                <Meter percent={s.percent} />
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
