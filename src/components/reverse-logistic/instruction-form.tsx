'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { INSTRUCTION_TYPES, INSTRUCTION_TYPE_LABELS, isShippingType, type InstructionType } from '@/lib/rl-instruction';
import { todayInWib } from '@/lib/wib';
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
  count,
  bins,
  busy,
  onSubmit,
}: {
  count: number;
  bins: string[];
  busy: boolean;
  onSubmit: (details: InstructionDetails) => void;
}) {
  const [v, setV] = useState(emptyDetails);
  const set = (key: keyof InstructionDetails) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setV({ ...v, [key]: e.target.value });
  const shipping = isShippingType(v.type);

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
      <div className="sm:col-span-3">
        <Button type="submit" disabled={busy || count === 0} isLoading={busy}>
          Buat tiket untuk {count} barang
        </Button>
      </div>
    </form>
  );
}
