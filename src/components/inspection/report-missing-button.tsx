'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

export interface MissingReport {
  returnOrderId: string;
  /** Null hanya untuk data lama tanpa baris kedatangan. */
  shipmentId: string | null;
  rmaNumber: string;
  trackingNumber: string;
  /** Alasan paket ini belum bisa dilaporkan. */
  blockedReason: string | null;
}

interface ReportMissingProps extends MissingReport {
  onReported: (message: string) => void;
}

export function ReportMissingDialog({
  returnOrderId, shipmentId, rmaNumber, trackingNumber, blockedReason, onReported, onClose,
}: ReportMissingProps & { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/inspection/report-missing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnOrderId, shipmentId, notes }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal melaporkan paket.');
      onClose();
      onReported(json.message);
    } catch (err) {
      setError((err as Error).message);
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="report-missing-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-md rounded-lg bg-white border border-slate-200 shadow-xl overflow-hidden text-left backdrop:bg-slate-900/50"
    >
      <form onSubmit={handleSubmit}>
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 id="report-missing-title" className="text-sm font-bold text-slate-900">Barang tidak ditemukan</h3>
          <p className="mt-0.5 text-xs text-slate-500 font-mono">{rmaNumber} · {trackingNumber}</p>
        </div>
        <div className="p-5 space-y-3 text-xs text-slate-700">
          {blockedReason ? (
            <p className="p-2.5 rounded border border-amber-200 bg-amber-50 text-amber-900">{blockedReason}</p>
          ) : (
            <>
              <p>Paket ini keluar dari antrean QC dan masuk tab Investigasi di QC Handover sampai ketemu.</p>
              <div className="space-y-1.5">
                <label htmlFor="report-missing-notes" className="block font-semibold">
                  Catatan<span className="text-rose-500 ml-0.5">*</span>
                </label>
                {/* textarea: Enter dari scanner tidak mengirim laporan. */}
                <textarea
                  id="report-missing-notes"
                  required
                  minLength={5}
                  maxLength={500}
                  rows={3}
                  placeholder="Mis. terakhir terlihat di rak antrean meja 2"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]"
                />
              </div>
            </>
          )}
          {error && <p role="alert" className="font-medium text-rose-700">{error}</p>}
        </div>
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>{blockedReason ? 'Tutup' : 'Batal'}</Button>
          {!blockedReason && <Button type="submit" isLoading={submitting}>Laporkan</Button>}
        </div>
      </form>
    </dialog>
  );
}

/** QC melaporkan paket yang sudah diterima tetapi tidak ada saat mau diperiksa (Issue #85). */
export function ReportMissingButton(props: ReportMissingProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="px-2.5 py-1 rounded border border-slate-200 bg-white text-xs font-medium text-slate-600 whitespace-nowrap hover:text-rose-700 hover:border-rose-300 transition-colors"
      >
        Barang tidak ditemukan
      </button>
      {open && <ReportMissingDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
