'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  INSTRUCTION_STATUS_LABELS,
  INSTRUCTION_TYPE_LABELS,
  type InstructionStatus,
  type InstructionType,
} from '@/lib/rl-instruction';

export interface TicketRow {
  id: string;
  ticketNumber: string;
  type: InstructionType;
  status: InstructionStatus;
  destinationName: string | null;
  scheduledDate: string | Date | null;
  reason: string | null;
  rejectReason: string | null;
  logisticsPartner: string | null;
  outboundAwb: string | null;
  createdAt: string | Date;
  destinationBin: { code: string } | null;
  createdBy: { name: string };
  handledBy: { name: string } | null;
  returnItem: {
    sku: string;
    productName: string;
    quantity: number;
    currentBin: { code: string } | null;
    returnOrder: { rmaNumber: string };
  };
}

export const fieldClass =
  'h-9 px-3 bg-slate-50 border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]';

const date = (v: string | Date) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' }).format(new Date(v));

export function TicketTable({ tickets, mode, canAct }: { tickets: TicketRow[]; mode: 'rl' | 'sc'; canAct: boolean }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState('ALL');
  const [status, setStatus] = useState('ALL');

  const rows = tickets.filter((t) => (type === 'ALL' || t.type === type) && (status === 'ALL' || t.status === status));

  async function act(id: string, body: { action: string; reason?: string }) {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/reverse-logistic/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  function reject(id: string) {
    const reason = window.prompt('Alasan penolakan (minimal 5 karakter):');
    if (reason !== null) void act(id, { action: 'REJECT', reason });
  }

  return (
    <div className="rounded-lg bg-white border border-slate-200 shadow-2xs">
      <div className="flex flex-wrap items-center gap-2 p-3 border-b border-slate-200">
        <select aria-label="Filter jenis" value={type} onChange={(e) => setType(e.target.value)} className={fieldClass}>
          <option value="ALL">Semua jenis</option>
          {Object.entries(INSTRUCTION_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)} className={fieldClass}>
          <option value="ALL">Semua status</option>
          {Object.entries(INSTRUCTION_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <span className="text-xs text-slate-500">{rows.length} tiket</span>
        {error && <span role="alert" className="text-xs font-medium text-rose-700">{error}</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {['Tiket', 'RMA / Barang', 'Instruksi', 'Detail', 'Status', 'Aksi'].map((h) => (
                <th key={h} className="py-2.5 px-3 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {rows.map((t) => (
              <tr key={t.id} className="align-top">
                <td className="py-2.5 px-3 whitespace-nowrap">
                  <div className="font-mono">{t.ticketNumber}</div>
                  <div className="text-slate-500">{date(t.createdAt)} · {t.createdBy.name}</div>
                </td>
                <td className="py-2.5 px-3">
                  <div className="font-mono">{t.returnItem.returnOrder.rmaNumber}</div>
                  <div>{t.returnItem.productName}</div>
                  <div className="text-slate-500">
                    {t.returnItem.sku} · {t.returnItem.quantity} pcs
                    {t.returnItem.currentBin && ` · bin ${t.returnItem.currentBin.code}`}
                  </div>
                </td>
                <td className="py-2.5 px-3 font-semibold">{INSTRUCTION_TYPE_LABELS[t.type]}</td>
                <td className="py-2.5 px-3">
                  {t.destinationName && <div>Tujuan: {t.destinationName}</div>}
                  {t.scheduledDate && <div>Pickup: {date(t.scheduledDate)}</div>}
                  {t.destinationBin && <div>Ke bin: {t.destinationBin.code}</div>}
                  {(t.logisticsPartner || t.outboundAwb) && <div>{t.logisticsPartner} {t.outboundAwb}</div>}
                  {t.reason && <div className="text-slate-500">{t.reason}</div>}
                  {t.rejectReason && <div className="text-rose-700">Ditolak: {t.rejectReason}</div>}
                </td>
                <td className="py-2.5 px-3 whitespace-nowrap">
                  {INSTRUCTION_STATUS_LABELS[t.status]}
                  {t.handledBy && <div className="text-slate-500">{t.handledBy.name}</div>}
                </td>
                <td className="py-2.5 px-3 whitespace-nowrap">
                  {canAct && mode === 'sc' && t.status === 'OPEN' && (
                    <div className="flex gap-1.5">
                      <Button size="sm" disabled={busyId === t.id} onClick={() => act(t.id, { action: 'ACCEPT' })}>Terima</Button>
                      <Button size="sm" variant="outline" disabled={busyId === t.id} onClick={() => reject(t.id)}>Tolak</Button>
                    </div>
                  )}
                  {canAct && mode === 'rl' && (t.status === 'OPEN' || t.status === 'IN_PROGRESS') && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === t.id}
                      onClick={() => window.confirm(`Batalkan tiket ${t.ticketNumber}?`) && act(t.id, { action: 'CANCEL' })}
                    >
                      Batalkan
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={6} className="py-8 text-center text-slate-500">Tidak ada tiket.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
