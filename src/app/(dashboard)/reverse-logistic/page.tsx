import React from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { auth } from '@/lib/auth';
import { canManageInstruction } from '@/lib/rl-instruction';
import { parseStockView } from '@/lib/rl-selection';
import { RlInstructionService } from '@/services/rl-instruction-service';
import { CreatedNotice } from '@/components/reverse-logistic/instruction-selection';
import { InstructionUpload } from '@/components/reverse-logistic/instruction-upload';
import { StockPicker } from '@/components/reverse-logistic/stock-picker';
import { TicketTable } from '@/components/reverse-logistic/ticket-table';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Reverse Logistic — WRMS',
  description: 'Instruksi tim Reverse Logistic untuk barang di gudang return',
};

export const dynamic = 'force-dynamic';

type Params = { [key: string]: string | string[] | undefined };

const TABS = [
  { key: 'stock', label: 'Pilih Barang', href: '/reverse-logistic' },
  { key: 'upload', label: 'Upload Excel', href: '/reverse-logistic?tab=upload' },
  { key: 'tickets', label: 'Daftar Tiket', href: '/reverse-logistic?tab=tickets' },
];

async function ReverseLogisticPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [params, session] = await Promise.all([searchParams, auth()]);
  const read = (key: string) => (typeof params[key] === 'string' ? (params[key] as string).trim() : '');
  const canManage = canManageInstruction(session?.user?.role);
  const tabs = TABS.filter((t) => canManage || t.key !== 'upload');
  const active = tabs.find((t) => t.key === read('tab'))?.key ?? 'stock';

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="px-5 pt-5 rounded-lg bg-white border border-slate-200 shadow-2xs">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Reverse Logistic</h1>
        <p className="text-xs text-slate-500 mt-1">
          Pilih barang dari stok gudang, lalu beri instruksi sekaligus. Tanpa instruksi, barang tidak keluar.
        </p>
        <nav aria-label="Tampilan Reverse Logistic" className="flex gap-2 mt-3">
          {tabs.map((tab) => (
            <Link
              key={tab.key}
              href={tab.href}
              aria-current={tab.key === active ? 'page' : undefined}
              className={clsx(
                'px-4 py-2.5 text-xs font-semibold border-b-2',
                tab.key === active ? 'border-[#0A66C2] text-[#0A66C2]' : 'border-transparent text-slate-500 hover:text-slate-800'
              )}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      </div>

      {active === 'stock' && <StockTab query={read('q')} view={parseStockView(read('show'))} page={Number(read('page'))} canManage={canManage} />}
      {active === 'upload' && <InstructionUpload />}
      {active === 'tickets' && (
        <>
          <CreatedNotice />
          <TicketTable tickets={await RlInstructionService.getTickets()} mode="rl" canAct={canManage} />
        </>
      )}
    </div>
  );
}

async function StockTab({ query, view, page, canManage }: { query: string; view: string; page: number; canManage: boolean }) {
  return <StockPicker stock={await RlInstructionService.getStock({ query, view, page })} query={query} view={view} canManage={canManage} />;
}

export default withPageAccess('/reverse-logistic', ReverseLogisticPage);
