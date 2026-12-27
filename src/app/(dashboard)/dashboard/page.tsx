import React from 'react';
import { Geist, Space_Grotesk, Space_Mono } from 'next/font/google';
import { clsx } from 'clsx';
import {
  CalendarDays,
  ClipboardCheck,
  PackageCheck,
  PackageOpen,
  Truck,
  UserRoundCog,
  type LucideIcon,
} from 'lucide-react';
import { AutoRefresh } from '@/components/dashboard/auto-refresh';
import { StorageContents } from '@/components/dashboard/storage-contents';
import { initialsOf } from '@/lib/dashboard';
import { DashboardService } from '@/services/dashboard-service';
import { PageLink } from '@/components/ui/action-gate';
import { withPageAccess } from '@/components/ui/page-access';

export const dynamic = 'force-dynamic';

const geist = Geist({ subsets: ['latin'] });
const heading = Space_Grotesk({ subsets: ['latin'] });
const mono = Space_Mono({ subsets: ['latin'], weight: ['400', '700'] });

function StatCard({ title, value, unit, detail, href, icon: Icon, highlight = false }: {
  title: string;
  value: number;
  unit: string;
  detail: string;
  href: string;
  icon: LucideIcon;
  highlight?: boolean;
}) {
  const card = clsx('rounded-lg bg-white border p-5 block', highlight ? 'border-[#0A66C2]' : 'border-slate-300');
  return (
    <PageLink href={href} className={clsx(card, 'hover:border-[#0A66C2] transition-colors')} plainClassName={card}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={clsx('text-sm font-semibold', highlight ? 'text-slate-900' : 'text-slate-600')}>{title}</h2>
        <Icon aria-hidden className={clsx('w-5 h-5 shrink-0', highlight ? 'text-[#0A66C2]' : 'text-slate-500')} />
      </div>
      <p className="mt-3 flex items-baseline gap-2">
        <span className={clsx(heading.className, 'text-4xl font-bold text-slate-900')}>{value}</span>
        <span className={clsx(mono.className, 'text-sm font-bold', highlight ? 'text-[#0A66C2]' : 'text-slate-600')}>
          {unit}
        </span>
      </p>
      <p className="mt-4 pt-3 border-t border-slate-300 text-xs text-slate-600">{detail}</p>
    </PageLink>
  );
}

async function DashboardPage() {
  const { today, arrivals, flow, qcProgress, storage } = await DashboardService.getDaily();
  const { merchant, customer, other } = flow.shipOut;
  const qcDone = qcProgress.reduce((n, p) => n + p.done, 0);
  const { waitingReceipt, pending, carriedOver, waitingReturn } = flow.qc;
  const qcTotal = qcDone + pending;
  const qcPercent = qcTotal > 0 ? Math.floor((qcDone / qcTotal) * 100) : 0;
  const dateLabel = new Date(`${today}T00:00:00Z`).toLocaleDateString('id-ID', { dateStyle: 'full', timeZone: 'UTC' });

  return (
    <div className={clsx(geist.className, 'space-y-5 max-w-7xl mx-auto')}>
      <AutoRefresh />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={clsx(heading.className, 'text-2xl font-semibold tracking-tight text-slate-900')}>
            Warehouse Control Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantauan arus masuk RMA, antrean inspeksi QC, dan isi gudang.
          </p>
        </div>
        <p
          className={clsx(
            mono.className,
            'inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900'
          )}
        >
          <CalendarDays aria-hidden className="w-4 h-4 text-[#0A66C2]" />
          {dateLabel}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="Datang Hari Ini"
          value={arrivals.rma}
          unit="RMA"
          detail={`${arrivals.koli} koli tercatat`}
          href="/inbound-register"
          icon={Truck}
          highlight
        />
        <StatCard
          title="Sedang di QC"
          value={flow.inQc}
          unit="barang"
          detail={`Waiting Approve ${waitingReceipt} · Pending ${pending}${waitingReturn > 0 ? ` · Kembali ke SC ${waitingReturn}` : ''}`}
          href="/inventory?stage=QC"
          icon={ClipboardCheck}
        />
        <StatCard
          title="Akan Masuk Gudang"
          value={flow.waitingSc + flow.waitingPutaway}
          unit="barang"
          detail={`Menunggu SC ${flow.waitingSc} · Menunggu putaway ${flow.waitingPutaway}`}
          href="/putaway"
          icon={PackageCheck}
        />
        <StatCard
          title="Akan Dikirim Keluar"
          value={merchant + customer + other}
          unit="barang"
          detail={`Merchant ${merchant} · Customer ${customer}${other > 0 ? ` · Lainnya ${other}` : ''}`}
          href="/outbound"
          icon={PackageOpen}
        />
      </div>

      <section className="rounded-lg bg-white border border-slate-300 p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <UserRoundCog aria-hidden className="w-5 h-5 text-teal-700" />
          <h2 className={clsx(heading.className, 'text-lg font-semibold text-slate-900')}>Progress QC Hari Ini</h2>
          <span className={clsx(mono.className, 'px-2 py-0.5 rounded bg-slate-100 text-xs text-slate-600')}>
            {qcProgress.length} petugas · {qcProgress.filter((p) => p.online).length} online
          </span>
        </div>

        <div className="space-y-2">
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Waiting Approve', value: waitingReceipt, note: null },
              { label: 'Pending', value: pending, note: carriedOver > 0 ? `${carriedOver} sisa hari sebelumnya` : null },
              { label: 'Received QC', value: qcTotal, note: null },
              { label: 'Done', value: qcDone, note: null },
            ].map((m) => (
              <div key={m.label}>
                <dt className="text-xs text-slate-600">{m.label}</dt>
                <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                  <span className={clsx(heading.className, 'text-2xl font-bold text-slate-900')}>{m.value}</span>
                  {m.note && <span className="text-xs text-slate-600">{m.note}</span>}
                </dd>
              </div>
            ))}
          </dl>
          <div
            role="progressbar"
            aria-label="Barang selesai diperiksa"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={qcPercent}
            className="h-2 rounded-full bg-slate-200 overflow-hidden"
          >
            <div className="h-full rounded-full bg-teal-600" style={{ width: `${qcPercent}%` }} />
          </div>
          <p className="text-xs text-slate-600">
            {qcTotal === 0 ? 'Belum ada barang yang diterima QC.' : `${qcPercent}% done dari barang yang diterima QC.`}
          </p>
        </div>

        {qcProgress.length === 0 ? (
          <p className="text-xs text-slate-500">Belum ada petugas QC aktif.</p>
        ) : (
          <ul className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3">
            {qcProgress.map((p) => (
              <li key={p.id}>
                <PageLink
                  href={`/qc-results?${new URLSearchParams({ q: p.name, from: today, to: today })}`}
                  className="flex items-center gap-3 rounded-md border border-slate-300 bg-slate-50 px-3.5 py-2.5 hover:border-[#0A66C2] transition-colors"
                  plainClassName="flex items-center gap-3 rounded-md border border-slate-300 bg-slate-50 px-3.5 py-2.5"
                >
                  <span
                    aria-hidden
                    className={clsx(
                      mono.className,
                      'w-8 h-8 shrink-0 rounded text-xs inline-flex items-center justify-center',
                      p.online ? 'bg-teal-200 text-teal-900' : 'bg-slate-200 text-slate-600'
                    )}
                  >
                    {initialsOf(p.name)}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-slate-900 truncate">{p.name}</span>
                    <span className={clsx('flex items-center gap-1.5 text-xs', p.online ? 'text-teal-700 font-medium' : 'text-slate-600')}>
                      <span aria-hidden className={clsx('w-2 h-2 rounded-full', p.online ? 'bg-teal-500' : 'bg-slate-400')} />
                      {p.presence}
                    </span>
                  </span>
                  <span
                    className={clsx(mono.className, 'pl-3 border-l border-slate-300 text-sm font-bold text-slate-900 whitespace-nowrap')}
                  >
                    {p.done} done
                  </span>
                </PageLink>
              </li>
            ))}
          </ul>
        )}
      </section>

      <StorageContents storage={storage} headingClass={heading.className} monoClass={mono.className} />
    </div>
  );
}

export default withPageAccess('/dashboard', DashboardPage);
