'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { PrintLink } from '@/components/surat-jalan/print-link';

export interface ReQcReturnTicket {
  id: string;
  ticketNumber: string;
  returnItem: { sku: string; productName: string; quantity: number; returnOrder: { rmaNumber: string } };
}

export function ReQcReturnView({
  tickets,
  staff,
  canAct,
}: {
  tickets: ReQcReturnTicket[];
  staff: { id: string; name: string }[];
  canAct: boolean;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [receiverId, setReceiverId] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; id?: string } | null>(null);

  const selected = picked.filter((id) => tickets.some((t) => t.id === id));
  const allPicked = tickets.length > 0 && selected.length === tickets.length;

  async function submit() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/re-qc-handover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction: 'QC_TO_SC', ticketIds: selected, receiverId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setNotice({ ok: true, text: json.message, id: json.data.id });
      setPicked([]);
      router.refresh();
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg bg-white border border-slate-200 text-xs">
      {notice && (
        <p role="alert" className={`p-3 border-b border-slate-200 font-medium ${notice.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
          {notice.text} {notice.id && <PrintLink type="qc-ulang" id={notice.id} />}
        </p>
      )}
      <table className="w-full text-left">
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            <th className="py-2 px-3 w-8">
              <input
                type="checkbox"
                aria-label="Pilih semua"
                checked={allPicked}
                disabled={!canAct || tickets.length === 0}
                onChange={() => setPicked(allPicked ? [] : tickets.map((t) => t.id))}
              />
            </th>
            {['No Tiket', 'No RMA', 'SKU / Produk', 'Qty'].map((h) => (
              <th key={h} className="py-2 px-3 font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-slate-800">
          {tickets.map((t) => (
            <tr key={t.id}>
              <td className="py-2 px-3">
                <input
                  type="checkbox"
                  aria-label={`Pilih ${t.ticketNumber}`}
                  disabled={!canAct}
                  checked={picked.includes(t.id)}
                  onChange={() => setPicked((p) => (p.includes(t.id) ? p.filter((x) => x !== t.id) : [...p, t.id]))}
                />
              </td>
              <td className="py-2 px-3 font-mono">{t.ticketNumber}</td>
              <td className="py-2 px-3 font-mono">{t.returnItem.returnOrder.rmaNumber}</td>
              <td className="py-2 px-3">{t.returnItem.productName} · {t.returnItem.sku}</td>
              <td className="py-2 px-3">{t.returnItem.quantity}</td>
            </tr>
          ))}
          {tickets.length === 0 && (
            <tr><td colSpan={5} className="py-8 text-center text-slate-500">Tidak ada barang selesai QC ulang yang menunggu diserahkan.</td></tr>
          )}
        </tbody>
      </table>
      {canAct && (
        <div className="flex flex-wrap items-center gap-2 p-3 border-t border-slate-200">
          <select
            aria-label="Petugas Stock Control"
            value={receiverId}
            onChange={(e) => setReceiverId(e.target.value)}
            className="h-9 px-3 rounded-md border border-slate-300"
          >
            <option value="">Pilih petugas Stock Control</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <Button size="sm" disabled={busy || !receiverId || selected.length === 0} onClick={submit}>
            Serahkan ke SC ({selected.length})
          </Button>
        </div>
      )}
    </div>
  );
}
