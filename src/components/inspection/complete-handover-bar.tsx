'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MIN_REJECT_REASON } from '@/lib/qc-rejection';

/** Menutup serah terima satu manifest; paket yang belum di-scan ditolak (Issue #83). */
export function CompleteHandoverBar({ manifestId, received, missing, canComplete, receiverName, onCompleted }: {
  manifestId: string;
  received: number;
  /** RMA yang belum di-scan. */
  missing: string[];
  canComplete: boolean;
  receiverName: string | null;
  onCompleted: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!canComplete) {
    return (
      <p className="px-4 py-3 border-t border-slate-200 text-xs text-slate-600">
        Selesai Terima dilakukan oleh {receiverName ?? 'petugas QC'} atau Warehouse Lead.
      </p>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missing.length > 0 && !confirming) {
      setConfirming(true);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/inspection/complete-manifest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manifestId, reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menutup serah terima.');
      onCompleted(json.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="px-4 py-3 border-t border-slate-200 space-y-3 text-xs">
      {confirming && missing.length > 0 && (
        <div className="p-3 rounded-md bg-amber-50 border border-amber-200 space-y-3">
          <p className="text-amber-900">
            <strong>{missing.length} paket belum di-scan</strong> dan akan ditolak:{' '}
            <span className="font-mono">{missing.join(', ')}</span>. Paketnya kembali menjadi tanggung jawab Inbound.
          </p>
          <Input
            id={`reject-reason-${manifestId}`}
            label="Alasan penolakan"
            required
            autoFocus
            minLength={MIN_REJECT_REASON}
            maxLength={300}
            placeholder="Mis. fisik tidak ada saat serah terima"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      )}
      {error && <p role="alert" className="font-medium text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-slate-600">{received} paket sudah di-scan{missing.length > 0 && `, ${missing.length} belum`}</span>
        <span className="flex gap-2">
          {confirming && (
            <Button type="button" size="sm" variant="outline" disabled={submitting} onClick={() => setConfirming(false)}>Batal</Button>
          )}
          <Button type="submit" size="sm" isLoading={submitting}>
            {confirming && missing.length > 0 ? `Tolak ${missing.length} & Selesai` : 'Selesai Terima'}
          </Button>
        </span>
      </div>
    </form>
  );
}
