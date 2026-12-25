'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { koliLabel } from '@/constants/koli';
import { Button } from '@/components/ui/button';
import { createScanDetector } from '@/lib/scan-detector';
import type { RepeatShipmentType } from '@/services/handover-service';

const ARRIVAL_TYPES: { value: RepeatShipmentType; label: string; badge: string; notes: string }[] = [
  {
    value: 'SUPPLEMENTARY',
    label: 'Paket Susulan (Kelengkapan / Koli Tertinggal)',
    badge: 'SUSULAN',
    notes: 'Susulan kelengkapan / koli tertinggal di hub',
  },
  {
    value: 'RETURN_FROM_SC',
    label: 'Balikan dari Service Center',
    badge: 'BALIKAN SC',
    notes: 'Balikan dari Service Center',
  },
  {
    value: 'RETURN_FROM_MP',
    label: 'Balikan Gagal Kirim MP / Alamat Tidak Ketemu',
    badge: 'BALIKAN MP',
    notes: 'Balikan gagal kirim MP / alamat tidak ketemu',
  },
  {
    value: 'EXCHANGE_REPLACEMENT',
    label: 'Barang Pengganti Tukar Guling',
    badge: 'PENGGANTI',
    notes: 'Barang pengganti tukar guling',
  },
];

export interface RepeatArrival {
  rmaNumber: string;
  trackingNumber: string;
  koliCount: number;
  productName: string;
  tradeType: string;
  merchantName?: string | null;
  alertTitle: string;
  alertDescription: string;
  suggestedType: RepeatShipmentType;
}

export function RepeatArrivalDialog({
  arrival,
  onCancel,
  onConfirm,
}: {
  arrival: RepeatArrival;
  onCancel: () => void;
  onConfirm: (type: RepeatShipmentType, notes: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const suggestedRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLInputElement>(null);
  const [detectScan] = useState(createScanDetector);
  const notesBeforeScanRef = useRef('');
  const [selectedType, setSelectedType] = useState<RepeatShipmentType | null>(null);
  const [notes, setNotes] = useState('');
  const [scanBlocked, setScanBlocked] = useState(false);

  // showModal membuat form di belakangnya tidak bisa difokus maupun menerima ketikan scanner.
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    suggestedRef.current?.focus();
    return () => dialog?.close();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const inNotes = e.target === notesRef.current;
    const result = detectScan(e.key, e.timeStamp, inNotes);
    if (result === 'burst-start') notesBeforeScanRef.current = notes;
    if (result !== 'scan') return;
    // Enter dari scanner tidak boleh menekan tombol yang sedang fokus.
    e.preventDefault();
    if (inNotes) setNotes(notesBeforeScanRef.current);
    setScanBlocked(true);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="repeat-arrival-title"
      onKeyDownCapture={handleKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="m-auto w-full max-w-lg rounded-lg bg-white border border-slate-200 shadow-xl overflow-hidden backdrop:bg-slate-900/50"
    >
      <div className="px-5 py-4 bg-amber-50 border-b border-amber-200 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h3 id="repeat-arrival-title" className="text-sm font-bold text-slate-900">{arrival.alertTitle}</h3>
          <p className="text-xs text-slate-700 leading-relaxed">{arrival.alertDescription}</p>
        </div>
      </div>

      <div className="p-5 space-y-4 text-xs">
        {scanBlocked && (
          <p role="alert" className="p-2.5 rounded border border-rose-200 bg-rose-50 font-semibold text-rose-700">
            Selesaikan dulu paket ini, lalu scan ulang.
          </p>
        )}

        <div className="p-3 rounded bg-slate-50 border border-slate-200 grid grid-cols-2 gap-2">
          <div>
            <span className="text-[10px] uppercase text-slate-500 block">No. RMA</span>
            <span className="font-mono font-bold text-[#0A66C2]">{arrival.rmaNumber}</span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-slate-500 block">No. Resi</span>
            <span className="font-mono font-medium text-slate-800">{arrival.trackingNumber}</span>
          </div>
          <div className="col-span-2">
            <span className="text-[10px] uppercase text-slate-500 block">Produk</span>
            <span className="font-medium text-slate-900">
              {arrival.productName} ({koliLabel(arrival.koliCount)})
            </span>
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="mb-2 text-[11px] font-semibold text-slate-700 uppercase tracking-wider">
            Pilih Jenis Kedatangan Ulang
          </legend>
          {ARRIVAL_TYPES.map((opt) => (
            <label
              key={opt.value}
              className={`flex items-center justify-between p-2.5 rounded border cursor-pointer transition-colors ${
                selectedType === opt.value ? 'border-[#0A66C2] bg-blue-50/50' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-2 font-medium text-slate-800">
                <input
                  ref={opt.value === arrival.suggestedType ? suggestedRef : undefined}
                  type="radio"
                  name="repeatShipmentType"
                  checked={selectedType === opt.value}
                  onChange={() => {
                    setSelectedType(opt.value);
                    setNotes(opt.notes);
                  }}
                />
                {opt.label}
                {opt.value === arrival.suggestedType && (
                  <span className="text-[10px] font-semibold text-emerald-700">Disarankan</span>
                )}
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                {opt.badge}
              </span>
            </label>
          ))}
        </fieldset>

        <div className="space-y-1">
          <label
            htmlFor="repeat-arrival-notes"
            className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider"
          >
            Catatan Kedatangan (Opsional)
          </label>
          <input
            id="repeat-arrival-notes"
            ref={notesRef}
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 rounded border border-slate-300 text-xs focus:outline-hidden focus:ring-1 focus:ring-[#0A66C2]"
          />
        </div>
      </div>

      <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          Batal
        </Button>
        <Button
          type="button"
          disabled={!selectedType}
          onClick={() => selectedType && onConfirm(selectedType, notes)}
        >
          Konfirmasi &amp; Tambahkan
        </Button>
      </div>
    </dialog>
  );
}
