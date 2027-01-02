import React from 'react';
import Form from 'next/form';
import Link from 'next/link';
import { Geist, Geist_Mono, Space_Grotesk } from 'next/font/google';
import { Search } from 'lucide-react';
import { clsx } from 'clsx';
import { StorageService } from '@/services/storage-service';
import { selectBins, type BinFilter } from '@/lib/storage';
import { withPageAccess } from '@/components/ui/page-access';
import { StorageBins } from '@/components/storage/storage-bins';
import { StorageRecap } from '@/components/storage/storage-recap';
import { parseStayFilter, type StayFilter } from '@/lib/stock-control';
import { StockControlService } from '@/services/stock-control-service';

export const metadata = {
  title: 'Storage — WRMS',
  description: 'Isi per bin, dan rekap barang masuk dan keluar Stock Control',
};

export const dynamic = 'force-dynamic';

const geist = Geist({ subsets: ['latin'] });
const heading = Space_Grotesk({ subsets: ['latin'], variable: '--font-storage-heading' });
const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-storage-mono' });

type Params = { [key: string]: string | string[] | undefined };

const TABS = [
  { key: 'bin', label: 'Per Bin', href: '/storage' },
  { key: 'rekap', label: 'Rekap', href: '/storage?tab=rekap' },
];

function readBinFilter(params: Params): BinFilter {
  const read = (key: string) => (typeof params[key] === 'string' ? params[key].trim() : null);
  return { q: read('q') ?? '', type: read('type') ?? '', bin: read('bin') };
}

async function StoragePage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const active = params.tab === 'rekap' ? 'rekap' : 'bin';
  const filter = readBinFilter(params);

  return (
    <div className={clsx(geist.className, heading.variable, mono.variable, 'max-w-7xl mx-auto py-2')}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h1 className="font-(family-name:--font-storage-heading) text-2xl font-semibold text-slate-900">Storage</h1>
          <p className="mt-1 text-sm text-slate-600">
            {active === 'rekap'
              ? 'Barang yang masuk dan keluar Stock Control, satu baris per periode. Tanggal mengikuti WIB.'
              : 'Filter tipe bin atau cari kode bin langsung dalam satu tabel.'}
          </p>
        </div>
        {active === 'bin' && (
          <Form action="/storage" scroll={false} className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative flex-1 sm:w-80 sm:flex-none">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 w-4 h-4 -translate-y-1/2 text-slate-500" />
              <input
                key={filter.q}
                name="q"
                defaultValue={filter.q}
                placeholder="Cari kode bin..."
                aria-label="Cari kode bin"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-500 focus:border-[#022448] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="h-9 rounded-lg bg-[#022448] px-4 text-sm font-medium text-white transition-colors hover:bg-[#0B3766] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#022448]/40"
            >
              Cari
            </button>
          </Form>
        )}
      </div>
      <nav aria-label="Tampilan Storage" className="mt-7 flex gap-6 border-b border-slate-200 text-sm font-medium">
        {TABS.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={tab.key === active ? 'page' : undefined}
            className={clsx(
              'border-b-2 pb-3 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#022448]/40',
              tab.key === active ? 'border-[#022448] text-[#022448]' : 'border-transparent text-slate-600 hover:text-slate-900'
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <div className="mt-6 space-y-4">{active === 'rekap' ? <RecapTab params={params} /> : <BinTab filter={filter} />}</div>
    </div>
  );
}

async function RecapTab({ params }: { params: Params }) {
  const query = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => typeof e[1] === 'string'));
  let filter: StayFilter;
  try {
    filter = parseStayFilter(query);
  } catch (error) {
    return <StorageRecap filter={parseStayFilter(new URLSearchParams())} recap={null} error={(error as Error).message} />;
  }
  return <StorageRecap filter={filter} recap={await StockControlService.getRecap(filter, Number(query.get('page')))} error={null} />;
}

async function BinTab({ filter }: { filter: BinFilter }) {
  const selection = selectBins(await StorageService.getBins(), filter);
  const contents = selection.opened ? await StorageService.getBinContents(selection.opened.id) : [];
  return <StorageBins filter={filter} selection={selection} contents={contents} />;
}

export default withPageAccess('/storage', StoragePage);
