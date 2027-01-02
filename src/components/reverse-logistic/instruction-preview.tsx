'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { ArrowLeft, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BoxTag } from '@/components/ui/box-cell';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';
import { INSTRUCTION_TYPES, INSTRUCTION_TYPE_LABELS, isShippingType, sharedAwbProblem } from '@/lib/rl-instruction';
import { buildInstructions, removeItems, type InstructionDetails } from '@/lib/rl-selection';
import { todayInWib } from '@/lib/wib';
import { useInstructionSelection, useSubmitInstructions } from './instruction-selection';
import { fieldClass } from './ticket-table';

const card = 'p-5 rounded-lg bg-white border border-slate-200 shadow-2xs';
const warning = 'px-3 py-2 rounded-md border bg-amber-50 border-amber-200 text-xs text-amber-900';
const dateLabel = (date: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date));

/** Langkah 2: instruksi diisi sekali, daftar barangnya diperiksa, lalu tiketnya dibuat (Issue #141). */
export function InstructionPreview({ bins }: { bins: string[] }) {
  const router = useRouter();
  const { selected, setSelected, details, setDetails, awbs, setAwbs } = useInstructionSelection();
  const { submit, busy, error } = useSubmitInstructions();

  const items = [...selected.values()];
  if (items.length === 0) {
    return (
      <div className={clsx(card, 'text-center space-y-2 text-xs text-slate-500')}>
        <p>Belum ada barang yang dipilih.</p>
        <Link href="/reverse-logistic" className="font-semibold text-[#0A66C2] hover:underline">Pilih barang dari stok gudang</Link>
      </div>
    );
  }

  const { type } = details;
  const shipping = isShippingType(type);
  const rmaCount = new Set(items.map((i) => i.rmaNumber)).size;
  const blocked = type === 'RE_QC' ? items.filter((i) => i.reQcIneligibleReason) : [];
  const chosenIn = (boxId: string) => new Set(items.filter((i) => i.box?.id === boxId).map((i) => i.rmaNumber));
  const splitBoxes = [
    ...new Map(items.flatMap(({ box, boxWaiting }) => (box ? [[box.id, boxWaiting.filter((rma) => !chosenIn(box.id).has(rma))] as const] : []))),
  ].filter(([, left]) => left.length > 0);
  const awbProblem = shipping
    ? sharedAwbProblem(items.map((i) => ({ rmaNumber: i.rmaNumber, outboundAwb: awbs[i.returnItemId] ?? '' })))
    : null;

  const set = (key: keyof InstructionDetails) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDetails({ ...details, [key]: e.target.value });
  const field = (label: string, key: keyof InstructionDetails, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
      {label}
      <input className={fieldClass} value={details[key]} onChange={set(key)} {...props} />
    </label>
  );
  const summary = [
    `${items.length} barang (${rmaCount} RMA)`,
    INSTRUCTION_TYPE_LABELS[type],
    ...(shipping
      ? [details.destinationName, details.scheduledDate && `pickup ${dateLabel(details.scheduledDate)}`, details.logisticsPartner]
      : [type === 'RELOCATION' && details.destinationBinCode && `ke bin ${details.destinationBinCode}`]),
  ].filter(Boolean);

  return (
    <form
      data-sticky-panel
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(buildInstructions(items, details, awbs));
      }}
    >
      <div className={clsx(card, 'space-y-4')}>
        <div>
          <button
            type="button"
            onClick={() => router.back()}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A66C2] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Kembali pilih barang
          </button>
          <h1 className="mt-2 text-xl font-bold tracking-tight text-slate-900">Preview Instruksi</h1>
          <p className="text-xs text-slate-500 mt-1">
            Instruksi ini berlaku untuk semua barang di bawah. Setelah submit, tiketnya masuk ke Stock Control. Barang yang sudah di Packer
            atau Outbound langsung memakai instruksinya.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            Jenis instruksi
            <select className={fieldClass} value={type} onChange={set('type')}>
              {INSTRUCTION_TYPES.map((t) => <option key={t} value={t}>{INSTRUCTION_TYPE_LABELS[t]}</option>)}
            </select>
          </label>
          {shipping ? (
            <>
              {field('Tujuan', 'destinationName', { required: true })}
              {field('Tanggal pickup', 'scheduledDate', { type: 'date', required: true, min: todayInWib() })}
              {field('Logistik (boleh menyusul)', 'logisticsPartner')}
            </>
          ) : (
            <>
              {type === 'RELOCATION' && (
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                  Bin tujuan
                  <select className={fieldClass} value={details.destinationBinCode} onChange={set('destinationBinCode')} required>
                    <option value="">Pilih bin</option>
                    {bins.map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                </label>
              )}
              {field('Alasan', 'reason', { required: true })}
            </>
          )}
        </div>
      </div>

      {blocked.length > 0 && (
        <div role="alert" className={warning}>
          <ul className="max-h-40 overflow-y-auto space-y-0.5">
            {blocked.map((i) => (
              <li key={i.returnItemId}>
                <strong className="font-mono">{i.rmaNumber}</strong> / {i.sku}: {i.reQcIneligibleReason}
              </li>
            ))}
          </ul>
          <button type="button" className="mt-1 font-semibold underline" onClick={() => setSelected(removeItems(selected, blocked))}>
            Keluarkan {blocked.length} barang ini dari daftar
          </button>
        </div>
      )}
      {splitBoxes.length > 0 && (
        <div role="alert" className={warning}>
          <ul className="space-y-0.5">
            {splitBoxes.map(([id, left]) => (
              <li key={id}>
                <strong className="font-mono">{[...chosenIn(id)].join(', ')}</strong> satu box dengan{' '}
                <strong className="font-mono">{left.join(', ')}</strong> yang belum dipilih.
              </li>
            ))}
          </ul>
          <p className="mt-1">
            Pilih seluruh isi box. Kalau hanya sebagian yang mau dikirim, pilih QC Ulang untuk semuanya supaya dipisah QC dulu.
          </p>
        </div>
      )}

      <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {['No', 'RMA / AWB masuk', 'Barang', 'Qty', 'Posisi', ...(shipping ? ['AWB keluar (boleh menyusul)'] : []), ''].map((h) => (
                <th key={h} className="py-2.5 px-3 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {items.map((item, i) => (
              <tr key={item.returnItemId}>
                <td className="py-2.5 px-3 text-slate-500">{i + 1}</td>
                <td className="py-2.5 px-3 font-mono">
                  {item.rmaNumber}
                  <BoxTag box={item.box} rmaNumber={item.rmaNumber} inline />
                  <OriginTag origin={item.origin} />
                  <div className="text-slate-500">{item.trackingNumber}</div>
                </td>
                <td className="py-2.5 px-3">
                  {item.productName}
                  <div className="text-slate-500">{item.sku}</div>
                </td>
                <td className="py-2.5 px-3">{item.quantity}<PcsNote item={item} /></td>
                <td className="py-2.5 px-3">
                  {item.storage ?? item.location}
                  {item.storage && <div className="font-mono text-slate-500">{item.location}</div>}
                </td>
                {shipping && (
                  <td className="py-2.5 px-3">
                    <input
                      aria-label={`AWB keluar ${item.rmaNumber} ${item.sku}`}
                      className={clsx(fieldClass, 'w-52 font-mono')}
                      value={awbs[item.returnItemId] ?? ''}
                      onChange={(e) => setAwbs({ ...awbs, [item.returnItemId]: e.target.value })}
                    />
                  </td>
                )}
                <td className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    aria-label={`Keluarkan ${item.rmaNumber} ${item.sku}`}
                    title={item.box ? 'Keluarkan beserta isi box-nya' : 'Keluarkan dari daftar'}
                    onClick={() => setSelected(removeItems(selected, [item]))}
                    className="p-1 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-white border border-[#0A66C2] shadow-lg text-xs">
        <div className="space-y-1">
          <p aria-label="Ringkasan instruksi" className="font-semibold text-slate-900">{summary.join(' · ')}</p>
          {(error ?? awbProblem) && <p role="alert" className="font-medium text-rose-700">{error ?? awbProblem}</p>}
        </div>
        <Button type="submit" isLoading={busy} disabled={blocked.length > 0 || splitBoxes.length > 0 || awbProblem !== null}>
          Submit {items.length} instruksi
        </Button>
      </div>
    </form>
  );
}
