'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Plus, ScanBarcode, X } from 'lucide-react';
import { MAX_SERIAL_NUMBERS, SERIAL_NUMBER_MAX_LENGTH } from '@/lib/qc-form';

/** Daftar SN / IMEI yang bisa ditambah. Enter, termasuk dari scanner, pindah ke baris berikutnya. */
export function SerialNumberFields({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  /** Objek baru setiap kali, supaya baris yang sama bisa difokuskan lagi. */
  const [focusTarget, setFocusTarget] = useState<{ index: number } | null>(null);
  const rows = values.length > 0 ? values : [''];

  // Baris baru baru ada setelah render.
  useEffect(() => {
    if (focusTarget) inputs.current[focusTarget.index]?.focus();
  }, [focusTarget]);

  const goToRowAfter = (index: number) => {
    if (index === rows.length - 1) {
      if (rows.length >= MAX_SERIAL_NUMBERS) return;
      onChange([...rows, '']);
    }
    setFocusTarget({ index: index + 1 });
  };
  /** Baris terakhir yang masih kosong dipakai dulu, supaya baris kosong tidak menumpuk. */
  const addRow = () => {
    const last = rows.length - 1;
    if (rows[last].trim()) goToRowAfter(last);
    else setFocusTarget({ index: last });
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">
          SN / IMEI <span className="font-normal text-slate-500">(opsional)</span>
        </p>
        <button
          type="button"
          disabled={rows.length >= MAX_SERIAL_NUMBERS}
          onClick={addRow}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-blue-50 text-sm font-medium text-[#0A66C2] hover:bg-blue-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A66C2]"
        >
          <Plus className="w-4 h-4" />
          Tambah SN / IMEI
        </button>
      </div>
      {rows.map((value, index) => (
        <div key={index} className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <ScanBarcode aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              ref={(el) => {
                inputs.current[index] = el;
              }}
              aria-label={`SN / IMEI ${index + 1}`}
              value={value}
              maxLength={SERIAL_NUMBER_MAX_LENGTH}
              autoComplete="off"
              placeholder="Scan atau ketik SN / IMEI..."
              onChange={(e) => onChange(rows.map((v, i) => (i === index ? e.target.value : v)))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                if (value.trim()) goToRowAfter(index);
              }}
              className="w-full h-10 pl-10 pr-3 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
            />
          </div>
          {rows.length > 1 && (
            <button
              type="button"
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
              aria-label={`Hapus SN / IMEI ${index + 1}`}
              className="p-2.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
