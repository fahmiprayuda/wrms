'use client';

import React from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { PrintLink } from '@/components/surat-jalan/print-link';
import { ReQcTag } from '@/components/warehouse-handover/re-qc-tag';
import { ScNote } from '@/components/warehouse-handover/sc-note';
import { formatKg } from '@/lib/surat-jalan';
import type { WarehouseManifestView } from '@/types/views';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';

const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

/** Manifest QC → SC terakhir. Isinya seperti saat diserahkan. */
export function ScHistoryTab({ manifests, pendingIds }: { manifests: WarehouseManifestView[]; pendingIds: Set<string> }) {
  if (manifests.length === 0) {
    return (
      <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-xs text-slate-500">
        Belum ada manifest serah terima QC ke Stock Control.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {manifests.map((m) => {
        const pending = pendingIds.has(m.id);
        return (
          <div key={m.id} className="bg-white rounded-lg border border-slate-200 overflow-hidden text-xs">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono font-bold text-[#0A66C2]">{m.manifestNumber}</span>
                <span
                  className={clsx(
                    'px-2 py-0.5 rounded text-[10px] font-semibold border',
                    pending
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  )}
                >
                  {pending ? 'Menunggu Checklist SC' : 'Sudah Dicek SC'}
                </span>
                <span className="text-slate-600">
                  {dateTime.format(new Date(m.createdAt))} · QC: <strong>{m.handedOverByName}</strong> → SC:{' '}
                  <strong>{m.receiverName}</strong>
                </span>
              </div>
              <div className="flex items-center gap-3 text-slate-700">
                <span>{m.totalPackages} paket · {formatKg(m.totalWeightKg)}</span>
                {!pending && <PrintLink type="qc-sc" id={m.id} />}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="text-slate-600">
                  <tr>
                    {['No RMA', 'Produk', 'Qty', 'Storage', 'Berat'].map((h) => (
                      <th key={h} className="py-2 px-4 font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {m.rows.map((r, i) => (
                    <tr key={i}>
                      <td className="py-2 px-4 whitespace-nowrap">
                        <Link href={`/rma/${encodeURIComponent(r.rmaNumber)}`} className="font-mono font-bold text-[#0A66C2] hover:underline">
                          {r.rmaNumber}
                        </Link>
                        {r.isReQc && <ReQcTag />}
                        <OriginTag origin={r.origin} />
                        {r.held && <span className="ml-2 font-semibold text-rose-700">Ditahan saat checklist</span>}
                      </td>
                      <td className="py-2 px-4">
                        {r.productName} <span className="font-mono text-[10px] text-slate-500">{r.sku}</span>
                        <ScNote note={r.scNotes} />
                      </td>
                      <td className="py-2 px-4">{r.quantity}<PcsNote item={r} /></td>
                      <td className="py-2 px-4 font-semibold">{r.storage ?? '-'}</td>
                      <td className="py-2 px-4 whitespace-nowrap">{r.isFirstOfPackage ? formatKg(r.weightKg) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}
