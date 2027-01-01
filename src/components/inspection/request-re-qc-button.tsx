'use client';

import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/error-message';
import { defaultReQcReason, type ReQcRequestOption } from '@/lib/re-qc-request';

interface RequestReQcProps extends ReQcRequestOption {
  shipmentId: string;
  rmaNumber: string;
  trackingNumber: string;
  onRequested: () => void;
}

function RequestReQcDialog({ shipmentId, rmaNumber, trackingNumber, boxmates, onRequested, onClose }: RequestReQcProps & { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState(() => defaultReQcReason(trackingNumber));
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
      const res = await fetch('/api/inspection/request-re-qc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shipmentId, reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal meminta QC Ulang.');
      onClose();
      onRequested();
    } catch (err) {
      setError(errorMessage(err, 'Gagal meminta QC Ulang.'));
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="request-re-qc-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-md rounded-lg bg-white border border-slate-200 shadow-xl overflow-hidden text-left backdrop:bg-slate-900/50"
    >
      <form onSubmit={handleSubmit}>
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 id="request-re-qc-title" className="text-sm font-bold text-slate-900">Minta QC Ulang</h3>
          <p className="mt-0.5 text-xs text-slate-500 font-mono">{rmaNumber}</p>
        </div>
        <div className="p-5 space-y-3 text-xs text-slate-700">
          <p>SC akan mengambil barang pertama dari rak dan menyerahkannya ke QC. Form paket susulan ini menunggu sampai barangnya datang.</p>
          {boxmates.length > 0 && (
            <p className="p-2.5 rounded border border-amber-200 bg-amber-50 text-amber-900">
              Barang pertama satu box dengan <strong className="font-mono">{boxmates.join(', ')}</strong>, jadi RMA itu ikut diambil dan perlu QC Ulang juga.
            </p>
          )}
          <div className="space-y-1.5">
            <label htmlFor="request-re-qc-reason" className="block font-semibold">
              Alasan<span className="text-rose-500 ml-0.5">*</span>
            </label>
            {/* textarea: Enter dari scanner tidak mengirim permintaan. */}
            <textarea
              id="request-re-qc-reason"
              required
              minLength={5}
              maxLength={500}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]"
            />
          </div>
          {error && <p role="alert" className="font-medium text-rose-700">{error}</p>}
        </div>
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Batal</Button>
          <Button type="submit" isLoading={submitting}>Kirim ke SC</Button>
        </div>
      </form>
    </dialog>
  );
}

/** QC meminta barang pertama diturunkan dari rak, supaya diperiksa bersama paket susulannya (Issue #135). */
export function RequestReQcButton(props: RequestReQcProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <Button type="button" size="sm" disabled={props.problem !== null} onClick={() => setOpen(true)} className="gap-1.5">
        <RotateCcw className="w-3.5 h-3.5" />
        Minta QC Ulang
      </Button>
      {props.problem && <span className="font-medium text-blue-900">{props.problem}</span>}
      {open && <RequestReQcDialog {...props} onClose={() => setOpen(false)} />}
    </div>
  );
}
