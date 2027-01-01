'use client';

import { PrintLink } from '@/components/surat-jalan/print-link';
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { BoxTag } from '@/components/ui/box-cell';
import { OriginTag } from '@/components/ui/origin-tag';
import { originLabel, type ItemOrigin } from '@/lib/package-content';
import { storageLabel } from '@/lib/storage';
import { PicSelect } from '@/components/ui/pic-select';
import type { PicOption } from '@/lib/pic';
import { withBoxmates, type ScBox } from '@/lib/sc-box';
import {
  INSTRUCTION_STATUS_LABELS,
  INSTRUCTION_TYPE_LABELS,
  isShippingType,
  nextExecutionStep,
  type InstructionStatus,
  type InstructionType,
} from '@/lib/rl-instruction';
import { todayInWib } from '@/lib/wib';
import { qtyText, type QtyWithPcs } from '@/lib/units';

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
  sentToQcAt: string | Date | null;
  /** Hanya diisi di antrean SC. */
  inStorage?: boolean;
  box: ScBox | null;
  /** Alasan tiket isi box yang sama belum bisa dijalankan bersama. */
  boxProblem: string | null;
  reQcSentManifestId: string | null;
  reQcReturnManifestId: string | null;
  destinationBin: { code: string } | null;
  createdBy: { name: string };
  handledBy: { name: string } | null;
  returnItem: QtyWithPcs & ItemOrigin & {
    sku: string;
    productName: string;
    currentBin: { code: string; binType: string } | null;
    returnOrder: { rmaNumber: string };
  };
}

export const fieldClass =
  'h-9 px-3 bg-slate-50 border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]';

const date = (v: string | Date) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' }).format(new Date(v));

/** Tanggal pickup tiket dalam format input tanggal. */
const pickupValue = (t: TicketRow) => (t.scheduledDate ? new Date(t.scheduledDate).toISOString().slice(0, 10) : '');

const stepOf = (t: TicketRow) => nextExecutionStep({ ...t, inStorage: t.inStorage ?? false });
const canHandToPacker = (t: TicketRow) => stepOf(t) === 'HAND_TO_PACKER' && !t.boxProblem;

export function TicketTable({
  tickets,
  mode,
  canAct,
  packers = [],
  pics = [],
  userId = '',
}: {
  tickets: TicketRow[];
  mode: 'rl' | 'sc';
  canAct: boolean;
  /** Petugas aktif yang bisa menerima barang di Packer. */
  packers?: { id: string; name: string }[];
  /** Pilihan PIC untuk barang yang diserahkan ke Packer atau dipindah. */
  pics?: PicOption[];
  userId?: string;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [picked, setPicked] = useState<string[]>([]);
  const [packerId, setPackerId] = useState('');
  const [picId, setPicId] = useState(userId);
  const [issued, setIssued] = useState<{ id: string; message: string } | null>(null);
  const [edit, setEdit] = useState<{ id: string; scheduledDate: string; logisticsPartner: string; outboundAwb: string } | null>(null);

  const rows = tickets.filter((t) => (type === 'ALL' || t.type === type) && (status === 'ALL' || t.status === status));

  // Hanya tiket yang masih bisa diserahkan yang dihitung, supaya pilihan lama tidak ikut terkirim.
  const readyForPacker = picked.filter((id) => tickets.some((t) => t.id === id && canHandToPacker(t)));

  // Isi satu box diserahkan utuh.
  const togglePick = (ticket: TicketRow) => {
    const ids = withBoxmates([ticket], tickets.filter(canHandToPacker)).map((t) => t.id);
    setPicked((p) => (p.includes(ticket.id) ? p.filter((id) => !ids.includes(id)) : [...new Set([...p, ...ids])]));
  };

  async function send(busyKey: string, url: string, method: string, body: object, hasSlip = false): Promise<boolean> {
    setBusyId(busyKey);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (hasSlip) setIssued({ id: json.data.id, message: json.message });
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusyId(null);
    }
  }

  const act = (id: string, body: { action: string; reason?: string }) =>
    send(id, `/api/reverse-logistic/${id}`, 'PATCH', body);
  async function saveShipping(e: React.FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const { id, ...fields } = edit;
    if (await send(id, `/api/reverse-logistic/${id}`, 'PATCH', { action: 'UPDATE_SHIPPING', ...fields })) setEdit(null);
  }

  function relocate(id: string) {
    const binCode = window.prompt('Scan / ketik kode bin tempat barang disimpan:');
    if (binCode) void send(id, `/api/reverse-logistic/${id}/execute`, 'POST', { action: 'RELOCATE', binCode, picId: picId || undefined });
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
        {canAct && mode === 'sc' && (
          <PicSelect label="PIC serah ke Packer / pindah bin" options={pics} value={picId} onChange={setPicId} />
        )}
        {error && <span role="alert" className="text-xs font-medium text-rose-700">{error}</span>}
      </div>
      {issued && (
        <p className="flex flex-wrap items-center gap-2 p-3 border-b border-slate-200 text-xs font-medium text-emerald-700">
          {issued.message} <PrintLink type="packer" id={issued.id} />
        </p>
      )}
      {canAct && mode === 'sc' && readyForPacker.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-3 border-b border-slate-200 bg-blue-50/50 text-xs">
          <strong>{readyForPacker.length} barang dipilih</strong>
          <select aria-label="Petugas Packer" value={packerId} onChange={(e) => setPackerId(e.target.value)} className={fieldClass}>
            <option value="">Pilih petugas Packer</option>
            {packers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <Button
            size="sm"
            disabled={!packerId || busyId === 'bulk'}
            onClick={() => send('bulk', '/api/reverse-logistic/handover', 'POST', { ticketIds: readyForPacker, packerId, picId: picId || undefined }, true)}
          >
            Serahkan ke Packer
          </Button>
        </div>
      )}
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
                  <div className="font-mono">
                    {t.returnItem.returnOrder.rmaNumber}
                    <BoxTag box={t.box} rmaNumber={t.returnItem.returnOrder.rmaNumber} inline />
                  </div>
                  <OriginTag origin={originLabel(t.returnItem)} />
                  <div>{t.returnItem.productName}</div>
                  <div className="text-slate-500">
                    {t.returnItem.sku} · {qtyText(t.returnItem)}
                    {t.returnItem.currentBin && ` · ${[storageLabel(t.returnItem.currentBin), t.returnItem.currentBin.code].filter(Boolean).join(' ')}`}
                  </div>
                </td>
                <td className="py-2.5 px-3 font-semibold">{INSTRUCTION_TYPE_LABELS[t.type]}</td>
                <td className="py-2.5 px-3">
                  {t.destinationName && <div>Tujuan: {t.destinationName}</div>}
                  {t.scheduledDate && <div>Pickup: {date(t.scheduledDate)}</div>}
                  {t.destinationBin && <div>Ke bin: {t.destinationBin.code}</div>}
                  {(t.logisticsPartner || t.outboundAwb) && <div>{t.logisticsPartner} {t.outboundAwb}</div>}
                  {t.reason && <div className="text-slate-500">{t.reason}</div>}
                  {t.rejectReason && <div className="text-rose-700">{INSTRUCTION_STATUS_LABELS[t.status]}: {t.rejectReason}</div>}
                  {t.boxProblem && <div className="max-w-xs text-amber-800">{t.boxProblem}</div>}
                  {t.reQcSentManifestId && <div><PrintLink type="qc-ulang" id={t.reQcSentManifestId} label="Surat jalan ke QC" /></div>}
                  {t.reQcReturnManifestId && <div><PrintLink type="qc-ulang" id={t.reQcReturnManifestId} label="Surat jalan dari QC" /></div>}
                  {edit?.id === t.id && (
                    <form onSubmit={saveShipping} className="mt-2 flex flex-col gap-1.5">
                      <input type="date" required aria-label="Tanggal pickup" min={edit.scheduledDate === pickupValue(t) ? undefined : todayInWib()} value={edit.scheduledDate} onChange={(e) => setEdit({ ...edit, scheduledDate: e.target.value })} className={fieldClass} />
                      <input aria-label="Logistik" placeholder="Logistik" value={edit.logisticsPartner} onChange={(e) => setEdit({ ...edit, logisticsPartner: e.target.value })} className={fieldClass} />
                      <input aria-label="AWB keluar" placeholder="AWB keluar" value={edit.outboundAwb} onChange={(e) => setEdit({ ...edit, outboundAwb: e.target.value })} className={fieldClass} />
                      <div className="flex gap-1.5">
                        <Button size="sm" type="submit" disabled={busyId === t.id}>Simpan</Button>
                        <Button size="sm" type="button" variant="outline" onClick={() => setEdit(null)}>Batal</Button>
                      </div>
                    </form>
                  )}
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
                  {canAct && mode === 'sc' && canHandToPacker(t) && (
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={picked.includes(t.id)}
                        onChange={() => togglePick(t)}
                      />
                      Serahkan ke Packer
                    </label>
                  )}
                  {canAct && mode === 'sc' && stepOf(t) === 'RELOCATE' && !t.boxProblem && (
                    <Button size="sm" disabled={busyId === t.id} onClick={() => relocate(t.id)}>{t.box ? 'Pindahkan box' : 'Pindahkan'}</Button>
                  )}
                  {mode === 'sc' && t.boxProblem && ['HAND_TO_PACKER', 'RELOCATE'].includes(stepOf(t) ?? '') && (
                    <span className="text-slate-500">Menunggu isi box lain</span>
                  )}
                  {mode === 'sc' && stepOf(t) === 'PICK_FOR_QC' && (
                    <span className="text-slate-500">Lihat daftar QC Ulang di atas</span>
                  )}
                  {mode === 'sc' && t.status === 'IN_PROGRESS' && stepOf(t) === null && (
                    <span className="text-slate-500">Barangnya belum ada di rak</span>
                  )}
                  {mode === 'sc' && stepOf(t) === 'WAITING_QC' && <span className="text-slate-500">Menunggu hasil QC</span>}
                  {canAct && mode === 'rl' && isShippingType(t.type) && (t.status === 'OPEN' || t.status === 'IN_PROGRESS') && edit?.id !== t.id && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mr-1.5"
                      onClick={() =>
                        setEdit({
                          id: t.id,
                          scheduledDate: pickupValue(t),
                          logisticsPartner: t.logisticsPartner ?? '',
                          outboundAwb: t.outboundAwb ?? '',
                        })
                      }
                    >
                      Ubah
                    </Button>
                  )}
                  {canAct && mode === 'rl' && (t.status === 'OPEN' || (t.status === 'IN_PROGRESS' && !t.sentToQcAt)) && (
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
