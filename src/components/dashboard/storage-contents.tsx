'use client';

import React from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import Link from 'next/link';
import { clsx } from 'clsx';
import { STORAGE_FILTERS, type StorageFilter, filterStorage } from '@/lib/dashboard';
import type { summarizeStorage } from '@/lib/storage';

const FILTER_LABELS: Record<StorageFilter, string> = { ALL: 'Semua', FILLED: 'Terisi', EMPTY: 'Kosong' };

export function StorageContents({
  storage,
  headingClass,
  monoClass,
}: {
  storage: ReturnType<typeof summarizeStorage>;
  headingClass: string;
  monoClass: string;
}) {
  const [filter, setFilter] = useUrlTab<StorageFilter>('storage', STORAGE_FILTERS, 'ALL');
  const visible = filterStorage(storage, filter);
  const occupied = storage.reduce((n, s) => n + s.occupied, 0);

  return (
    <section className="rounded-lg bg-white border border-slate-300 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-300">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className={clsx(headingClass, 'text-lg font-semibold text-slate-900')}>Isi Gudang</h2>
            <span className={clsx(monoClass, 'px-2 py-0.5 rounded bg-slate-100 text-xs text-slate-600')}>
              {occupied} unit
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">{storage.length} kategori penyimpanan.</p>
        </div>
        <div role="group" aria-label="Filter isi gudang" className="flex rounded-md border border-slate-300 bg-slate-50 p-1">
          {STORAGE_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={clsx(
                'px-3 py-1 rounded text-xs font-semibold transition-colors',
                filter === f ? 'bg-[#0A66C2] text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              {FILTER_LABELS[f]} ({filterStorage(storage, f).length})
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="py-8 text-center text-xs text-slate-500">
          {filter === 'FILLED' ? 'Belum ada kategori yang terisi.' : 'Tidak ada kategori yang kosong.'}
        </p>
      ) : (
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {visible.map((s) => (
            <Link
              key={s.binType}
              href={`/storage?type=${s.binType}`}
              className="rounded-md border border-slate-300 bg-slate-50 p-4 space-y-3 hover:border-[#0A66C2] transition-colors"
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">{s.label}</span>
                <span className={clsx(monoClass, 'text-xs text-slate-600')}>
                  {s.binCount} bin
                </span>
              </span>
              <span className={clsx(headingClass, 'block text-2xl font-bold text-slate-900')}>
                {s.occupied} <span className="text-xs font-normal text-slate-600">unit</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
