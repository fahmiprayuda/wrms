'use client';

import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { InstructionInput } from '@/lib/rl-instruction';
import { useSubmitInstructions } from './instruction-selection';

interface ImportPreview {
  valid: { row: number; label: string; instruction: InstructionInput }[];
  errors: { row: number; rmaNumber: string; message: string }[];
}

/** Instruksi dari file Excel, untuk jenis atau tujuan yang berbeda-beda per RMA. */
export function InstructionUpload() {
  const { submit, busy, error } = useSubmitInstructions();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  async function check(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    const body = new FormData();
    body.set('file', file);
    setPreview(null);
    setFileError(null);
    setChecking(true);
    try {
      const res = await fetch('/api/reverse-logistic/import', { method: 'POST', body });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setPreview(json.data);
    } catch (err) {
      setFileError((err as Error).message);
    } finally {
      setChecking(false);
      input.value = '';
    }
  }

  return (
    <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3 text-xs">
      <p className="text-slate-500">Pakai file ini kalau jenis instruksi atau tujuannya berbeda-beda per RMA.</p>
      <div className="flex flex-wrap items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- unduhan file dari API */}
        <a href="/api/reverse-logistic/template" className="inline-flex items-center gap-1.5 font-semibold text-[#0A66C2]">
          <Download className="w-3.5 h-3.5" /> Unduh Template
        </a>
        <input type="file" accept=".xlsx" aria-label="File instruksi" onChange={check} disabled={checking || busy} />
      </div>
      {(fileError ?? error) && <p role="alert" className="font-medium text-rose-700">{fileError ?? error}</p>}
      {preview && (
        <div className="space-y-2">
          <p><strong>{preview.valid.length}</strong> barang siap dibuat tiket, <strong>{preview.errors.length}</strong> baris ditolak.</p>
          {preview.errors.length > 0 && (
            <ul className="max-h-40 overflow-y-auto text-rose-700">
              {preview.errors.map((e, i) => <li key={i}>Baris {e.row} ({e.rmaNumber || '-'}): {e.message}</li>)}
            </ul>
          )}
          {preview.valid.length > 0 && (
            <>
              <ul className="max-h-40 overflow-y-auto text-slate-600">
                {preview.valid.map((v, i) => <li key={i}>Baris {v.row}: {v.label}</li>)}
              </ul>
              <Button isLoading={busy} onClick={() => submit(preview.valid.map((v) => v.instruction))}>
                Submit {preview.valid.length} instruksi
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
