'use client';

import React, { useEffect } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { mergedRowSpans, type SuratJalan } from '@/lib/surat-jalan';

const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

export function SuratJalanSheet({ doc, recordPrintId }: {
  doc: SuratJalan;
  /** ID manifest yang cetak pertamanya dicatat (Issue #103). */
  recordPrintId?: string;
}) {
  // `beforeprint` mencakup tombol Cetak dan Ctrl+P. Gagal mencatat tidak boleh menghalangi cetak.
  useEffect(() => {
    if (!recordPrintId) return;
    const record = () => {
      fetch('/api/surat-jalan/prints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manifestId: recordPrintId }),
        keepalive: true,
      }).catch(() => {});
    };
    window.addEventListener('beforeprint', record);
    return () => window.removeEventListener('beforeprint', record);
  }, [recordPrintId]);

  const spans = mergedRowSpans(doc.merge?.keys ?? doc.rows.map(() => null));

  return (
    <div className="bg-white text-slate-900 min-h-screen">
      <style>{'@page { size: A4; margin: 12mm; } @media print { body { background: #fff; } }'}</style>

      <div className="print:hidden flex justify-center p-3 border-b border-slate-200">
        <Button size="sm" onClick={() => window.print()} className="gap-1.5">
          <Printer className="w-3.5 h-3.5" />
          Cetak / Simpan PDF
        </Button>
      </div>

      <main className="max-w-[190mm] mx-auto p-6 print:p-0 text-xs space-y-4">
        <header className="border-b-2 border-slate-900 pb-3">
          <p className="text-[11px] text-slate-600">Warehouse Return Center</p>
          <h1 className="text-lg font-extrabold tracking-tight mt-1">SURAT JALAN — {doc.title}</h1>
          <p className="mt-1">
            <span className="font-mono font-bold">{doc.number}</span> · {dateTime.format(doc.createdAt)} WIB
          </p>
        </header>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-1">
          {[
            ['Dari', `${doc.from.role} — ${doc.from.name || '-'}`],
            ['Ke', `${doc.to.role} — ${doc.to.name || '-'}`],
            ...doc.meta,
          ].map(([label, value]) => (
            <div key={label} className="flex gap-2">
              <dt className="w-28 shrink-0 text-slate-500">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>

        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr>
              {['No', ...doc.columns].map((h) => (
                <th key={h} className="border border-slate-400 px-2 py-1 text-left font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {doc.rows.map((row, i) => (
              <tr key={i} className="break-inside-avoid">
                {[i + 1, ...row].map((cell, j) => {
                  // Kolom pertama adalah nomor urut, jadi indeks kolom dokumen bergeser satu.
                  const span = doc.merge?.columns.includes(j - 1) ? spans[i] : 1;
                  return span === 0 ? null : (
                    <td
                      key={j}
                      rowSpan={span}
                      className={`border border-slate-300 px-2 py-1 break-words ${span > 1 ? 'align-middle' : 'align-top'}`}
                    >
                      {cell}
                    </td>
                  );
                })}
              </tr>
            ))}
            {doc.rows.length === 0 && (
              <tr>
                <td colSpan={doc.columns.length + 1} className="border border-slate-300 px-2 py-4 text-center text-slate-500">
                  Tidak ada rincian.
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <p className="font-semibold">Total: {doc.totals.join(' · ')}</p>
        {doc.notes && <p>Catatan: {doc.notes}</p>}

        <div className="grid grid-cols-2 gap-10 pt-6 text-center break-inside-avoid">
          {[
            ['Penyerah', doc.from],
            ['Penerima', doc.to],
          ].map(([label, party]) => {
            const { role, name } = party as SuratJalan['from'];
            return (
              <div key={label as string}>
                <p className="font-semibold">{label as string}</p>
                <div className="h-16" />
                <p className="border-t border-slate-500 pt-1 mx-6 font-semibold">( {name || '................'} )</p>
                <p className="text-[10px] text-slate-500">{role}</p>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
