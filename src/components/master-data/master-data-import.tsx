'use client';

import React, { useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ImportRejection } from '@/lib/master-data-import';

interface ImportResult {
  summary: { created: number; updated: number; unchanged: number; rejected: number };
  rejected: ImportRejection[];
}

const SHOWN_REJECTIONS = 100;

/** Sel yang diawali = + - @ dijalankan Excel sebagai rumus. */
const csvCell = (value: string | number) => `"${String(value).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;

function downloadRejections(rejected: ImportRejection[]) {
  const lines = [['Baris', 'No RMA', 'Alasan'], ...rejected.map((r) => [r.row, r.rmaNumber, r.reason])];
  const csv = `\uFEFF${lines.map((l) => l.map(csvCell).join(';')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'import-ditolak.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export function MasterDataImport() {
  const [file, setFile] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(commit: boolean) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set('file', file);
      body.set('commit', String(commit));
      const res = await fetch('/api/master-data/import', { method: 'POST', body });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal memproses file.');
      setResult(json.data);
      setDone(commit);
      if (commit) {
        setFile(null);
        setInputKey((k) => k + 1);
      }
    } catch (e) {
      // File yang diubah setelah dipilih tidak bisa dikirim ulang oleh browser.
      setError(e instanceof TypeError ? 'Gagal mengirim file. Pilih ulang file-nya.' : (e as Error).message);
      setResult(null);
    } finally {
      setBusy(false);
    }
  }

  const changes = result ? result.summary.created + result.summary.updated : 0;

  return (
    <section className="pt-3 border-t border-slate-100 space-y-3 text-xs">
      <div>
        <h2 className="font-bold text-slate-900">Import Data Retur</h2>
        <p className="text-slate-500 mt-0.5">
          File .csv atau .xlsx, satu baris per barang, maksimal 5.000 baris / 2 MB. RMA yang sudah ada diganti dengan isi
          file. Format kolom AWB sebagai Text supaya digitnya tidak berubah.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <a
          href="/api/master-data/template"
          className="h-9 px-4 rounded-md bg-white border border-slate-300 font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
        >
          <Download className="w-3.5 h-3.5" />
          Unduh Template
        </a>
        <input
          key={inputKey}
          type="file"
          accept=".csv,.xlsx"
          aria-label="File data retur"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
            setError(null);
          }}
          className="text-xs text-slate-600"
        />
        <Button type="button" variant="outline" onClick={() => send(false)} disabled={!file} isLoading={busy}>
          <Upload className="w-3.5 h-3.5 mr-1.5" />
          Preview
        </Button>
        {result && !done && (
          <Button type="button" onClick={() => send(true)} disabled={changes === 0} isLoading={busy}>
            Import {changes} RMA
          </Button>
        )}
      </div>

      {error && <p role="alert" className="font-medium text-rose-700">{error}</p>}

      {result && (
        <div role="status" className="space-y-2">
          <p className={done ? 'font-semibold text-emerald-700' : 'text-slate-700'}>
            {done ? 'Import selesai: ' : 'Preview (belum disimpan): '}
            {result.summary.created} RMA baru, {result.summary.updated} diperbarui, {result.summary.unchanged} tidak berubah,{' '}
            {result.summary.rejected} ditolak.
          </p>
          {result.rejected.length > 0 && (
            <>
              <button type="button" onClick={() => downloadRejections(result.rejected)} className="text-[#0A66C2] font-semibold hover:underline">
                Unduh daftar yang ditolak ({result.rejected.length} baris)
              </button>
              <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-md">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      {['Baris', 'No RMA', 'Alasan'].map((h) => (
                        <th key={h} className="py-2 px-3 font-semibold">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.rejected.slice(0, SHOWN_REJECTIONS).map((r) => (
                      <tr key={r.row}>
                        <td className="py-1.5 px-3 font-mono">{r.row}</td>
                        <td className="py-1.5 px-3 font-mono">{r.rmaNumber || '-'}</td>
                        <td className="py-1.5 px-3 text-rose-700">{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {result.rejected.length > SHOWN_REJECTIONS && (
                <p className="text-slate-500">Menampilkan {SHOWN_REJECTIONS} baris pertama. Unduh daftar untuk semuanya.</p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
