'use client';

import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/error-message';
import { MAX_REASON_LENGTH, type ReQcTarget } from '@/lib/re-qc-request';

interface RequestReQcProps {
  shipmentId: string;
  rmaNumber: string;
  /** Barang lain dari RMA yang sama. Lebih dari satu: petugas memilih yang mau diturunkan. */
  targets: ReQcTarget[];
  /** Isian awal alasan, disusun dari isian formnya. */
  reasonFor: (target: ReQcTarget) => string;
  onRequested: () => void;
}

const targetText = (t: ReQcTarget) => `${t.arrival} · ${t.place} · ${t.quantity} qty`;

function RequestReQcDialog({ shipmentId, rmaNumber, targets, reasonFor, onRequested, onClose }: RequestReQcProps & { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [targetId, setTargetId] = useState(() => targets.find((t) => !t.problem)?.returnItemId);
  const target = targets.find((t) => t.returnItemId === targetId) ?? targets[0];
  /** Alasan yang sudah diketik; null selama masih mengikuti isian awalnya. */
  const [typed, setTyped] = useState<string | null>(null);
  const reason = typed ?? reasonFor(target);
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
        body: JSON.stringify({ shipmentId, returnItemId: target.returnItemId, reason }),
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
          <p>
            SC akan menyerahkan barang ini ke QC, lalu semuanya dihitung dan dinilai di satu form QC Ulang. Form yang ini menunggu
            sampai barangnya datang.
          </p>
          {targets.length === 1 ? (
            <p className="font-semibold text-slate-900">{targetText(target)}</p>
          ) : (
            <fieldset className="space-y-1.5">
              <legend className="mb-1 font-semibold">Barang yang diturunkan</legend>
              {targets.map((t) => (
                <label key={t.returnItemId} className="flex items-start gap-2">
                  <input
                    type="radio"
                    name="request-re-qc-target"
                    checked={t === target}
                    disabled={t.problem !== null}
                    onChange={() => setTargetId(t.returnItemId)}
                    className="mt-0.5"
                  />
                  <span>
                    {targetText(t)}
                    {t.problem && <span className="block text-slate-500">{t.problem}</span>}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {target.ticketNumber && (
            <p>Barang ini sudah punya tiket QC Ulang <strong className="font-mono">{target.ticketNumber}</strong>, jadi form ini ikut menunggu tiket itu.</p>
          )}
          {target.boxmates.length > 0 && (
            <p className="p-2.5 rounded border border-amber-200 bg-amber-50 text-amber-900">
              Barang ini satu box dengan <strong className="font-mono">{target.boxmates.join(', ')}</strong>, jadi RMA itu ikut diambil dan perlu QC Ulang juga.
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
              maxLength={MAX_REASON_LENGTH}
              rows={4}
              value={reason}
              onChange={(e) => setTyped(e.target.value)}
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

/** QC meminta barang RMA yang sama diturunkan dari rak, supaya disatukan dengan barang di formnya (Issue #135, #139). */
export function RequestReQcButton(props: RequestReQcProps) {
  const [open, setOpen] = useState(false);
  const problem = props.targets.some((t) => !t.problem) ? null : props.targets[0]?.problem;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <Button type="button" size="sm" disabled={problem !== null} onClick={() => setOpen(true)} className="gap-1.5">
        <RotateCcw className="w-3.5 h-3.5" />
        Minta QC Ulang
      </Button>
      {problem && <span className="font-medium">{problem}</span>}
      {open && <RequestReQcDialog {...props} onClose={() => setOpen(false)} />}
    </div>
  );
}
