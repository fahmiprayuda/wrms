'use client';

import React, { useState } from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import { clsx } from 'clsx';
import { PrintLink } from '@/components/surat-jalan/print-link';
import type { SuratJalanType } from '@/lib/surat-jalan';
import type { ManifestEntry } from '@/services/surat-jalan-service';

const TABS: { type: SuratJalanType; label: string }[] = [
  { type: 'kurir-inbound', label: 'Kurir → Inbound' },
  { type: 'inbound-qc', label: 'Inbound → QC' },
  { type: 'qc-sc', label: 'QC → SC' },
  { type: 'packer', label: 'Ke Packer' },
  { type: 'packer-outbound', label: 'Ke Outbound' },
  { type: 'outbound-kurir', label: 'Ke Kurir' },
  { type: 'qc-ulang', label: 'QC Ulang' },
];

const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

export function ManifestsClientView({ entries }: { entries: ManifestEntry[] }) {
  const [tab, setTab] = useUrlTab('tab', TABS.map((t) => t.type), 'kurir-inbound');
  const [search, setSearch] = useState('');

  const q = search.trim().toLowerCase();
  const matches = entries.filter((e) => !q || e.keywords.includes(q));
  const rows = matches.filter((e) => e.type === tab);

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="p-5 pb-0 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">History Manifest & Surat Jalan</h1>
          <p className="text-xs text-slate-500 mt-1">Arsip semua serah terima. Cari lalu cetak ulang surat jalannya.</p>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Cari manifest"
          placeholder="Cari no. manifest, RMA, AWB, koli, atau nama..."
          className="h-9 w-full max-w-md px-3 bg-slate-50 border border-slate-300 rounded-md text-xs focus:outline-none focus:border-[#0A66C2]"
        />
        <div className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button
              key={t.type}
              type="button"
              onClick={() => setTab(t.type)}
              className={clsx(
                'pb-2.5 px-3 text-xs font-semibold border-b-2',
                tab === t.type ? 'border-[#0A66C2] text-[#0A66C2]' : 'border-transparent text-slate-500'
              )}
            >
              {t.label} ({matches.filter((e) => e.type === t.type).length})
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {['No Manifest', 'Tanggal', 'Penyerah', 'Penerima', 'Isi', ''].map((h) => (
                <th key={h} className="py-2.5 px-4 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {rows.map((e) => (
              <tr key={e.id} className="hover:bg-slate-50">
                <td className="py-2.5 px-4 font-mono">{e.number}</td>
                <td className="py-2.5 px-4 whitespace-nowrap">{dateTime.format(new Date(e.createdAt))}</td>
                <td className="py-2.5 px-4">{e.from}</td>
                <td className="py-2.5 px-4">{e.to}</td>
                <td className="py-2.5 px-4">{e.summary}</td>
                <td className="py-2.5 px-4 text-right whitespace-nowrap">
                  {e.pendingLabel ? (
                    <span className="text-slate-500">{e.pendingLabel}</span>
                  ) : (
                    <>
                      <PrintLink type={e.type} id={e.id} label="Lihat & Cetak" />
                      {e.printLabel && <div className="mt-0.5 text-[11px] text-slate-500">{e.printLabel}</div>}
                    </>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={6} className="py-8 text-center text-slate-500">Tidak ada manifest.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
