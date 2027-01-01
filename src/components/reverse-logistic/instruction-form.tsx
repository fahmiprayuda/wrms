'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { INSTRUCTION_TYPES, INSTRUCTION_TYPE_LABELS, isShippingType, type InstructionType } from '@/lib/rl-instruction';
import { todayInWib } from '@/lib/wib';
import type { InstructionItemRow } from '@/services/rl-instruction-service';
import { fieldClass } from './ticket-table';

export interface InstructionDetails {
  type: InstructionType;
  destinationName: string;
  scheduledDate: string;
  destinationBinCode: string;
  reason: string;
  logisticsPartner: string;
  outboundAwb: string;
}

export const emptyDetails: InstructionDetails = {
  type: 'SEND_TO_MERCHANT',
  destinationName: '',
  scheduledDate: '',
  destinationBinCode: '',
  reason: '',
  logisticsPartner: '',
  outboundAwb: '',
};

export function InstructionForm({
  items,
  bins,
  busy,
  onSubmit,
  onRemove,
}: {
  items: InstructionItemRow[];
  bins: string[];
  busy: boolean;
  onSubmit: (details: InstructionDetails) => void;
  /** Keluarkan barang dari pilihan. */
  onRemove: (returnItemIds: string[]) => void;
}) {
  const [v, setV] = useState(emptyDetails);
  const set = (key: keyof InstructionDetails) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setV({ ...v, [key]: e.target.value });
  const shipping = isShippingType(v.type);
  const blocked = v.type === 'RE_QC' ? items.filter((i) => i.reQcIneligibleReason) : [];
  const chosenIn = (boxId: string) => new Set(items.filter((i) => i.box?.id === boxId).map((i) => i.rmaNumber));
  const splitBoxes = [
    ...new Map(items.flatMap(({ box, boxWaiting }) => (box ? [[box.id, boxWaiting.filter((rma) => !chosenIn(box.id).has(rma))] as const] : []))),
  ].filter(([, left]) => left.length > 0);
  const boxRmas = (id: string) => [...chosenIn(id)].join(', ');

  const field = (label: string, key: keyof InstructionDetails, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
      {label}
      <input className={fieldClass} value={v[key]} onChange={set(key)} {...props} />
    </label>
  );

  return (
    <form
      className="grid gap-3 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(v);
      }}
    >
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
        Jenis instruksi
        <select className={fieldClass} value={v.type} onChange={set('type')}>
          {INSTRUCTION_TYPES.map((t) => <option key={t} value={t}>{INSTRUCTION_TYPE_LABELS[t]}</option>)}
        </select>
      </label>
      {shipping ? (
        <>
          {field('Tujuan', 'destinationName', { required: true })}
          {field('Tanggal pickup', 'scheduledDate', { type: 'date', required: true, min: todayInWib() })}
          {field('Logistik (boleh menyusul)', 'logisticsPartner')}
          {field('AWB keluar (boleh menyusul)', 'outboundAwb')}
        </>
      ) : (
        <>
          {v.type === 'RELOCATION' && (
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Bin tujuan
              <select className={fieldClass} value={v.destinationBinCode} onChange={set('destinationBinCode')} required>
                <option value="">Pilih bin</option>
                {bins.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
          )}
          {field('Alasan', 'reason', { required: true })}
        </>
      )}
      {blocked.length > 0 && (
        <div role="alert" className="sm:col-span-3 px-3 py-2 rounded-md border bg-amber-50 border-amber-200 text-xs text-amber-900">
          <ul className="max-h-40 overflow-y-auto space-y-0.5">
            {blocked.map((i) => (
              <li key={i.returnItemId}>
                <strong className="font-mono">{i.rmaNumber}</strong> / {i.sku}: {i.reQcIneligibleReason}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="mt-1 font-semibold underline"
            onClick={() => onRemove(blocked.map((i) => i.returnItemId))}
          >
            Keluarkan {blocked.length} barang ini dari pilihan
          </button>
        </div>
      )}
      {splitBoxes.length > 0 && (
        <div role="alert" className="sm:col-span-3 px-3 py-2 rounded-md border bg-amber-50 border-amber-200 text-xs text-amber-900">
          <ul className="space-y-0.5">
            {splitBoxes.map(([id, left]) => (
              <li key={id}>
                <strong className="font-mono">{boxRmas(id)}</strong> satu box dengan <strong className="font-mono">{left.join(', ')}</strong> yang
                belum dicentang.
              </li>
            ))}
          </ul>
          <p className="mt-1">
            Centang seluruh isi box. Kalau hanya sebagian yang mau dikirim, pilih QC Ulang untuk semuanya supaya dipisah QC dulu.
          </p>
        </div>
      )}
      <div className="sm:col-span-3">
        <Button type="submit" disabled={busy || items.length === 0 || blocked.length > 0 || splitBoxes.length > 0} isLoading={busy}>
          Buat tiket untuk {items.length} barang
        </Button>
      </div>
    </form>
  );
}
