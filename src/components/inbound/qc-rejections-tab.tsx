'use client';

import React, { useState } from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { isAwaitingDecision, isVoided, LEAD_RESOLUTIONS, QC_RESOLUTION_LABELS } from '@/lib/qc-rejection';
import type { QcRejectionCase } from '@/types/views';

type Status = 'OPEN' | 'SOLVED';
const STATUS_LABELS: Record<Status, string> = { OPEN: 'Investigasi', SOLVED: 'Solved' };

const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
const format = (d: Date | string) => dateTime.format(new Date(d));

async function postAction(id: string, body: object): Promise<string> {
  const res = await fetch(`/api/inbound/qc-rejections/${id}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'Gagal menyelesaikan kasus.');
  return json.message;
}

/** Petunjuk langkah berikutnya untuk kasus yang masih terbuka. */
function nextStep(c: QcRejectionCase): string {
  if (c.arrivedShipmentId) return 'Paket RMA ini sudah datang lagi. Menunggu keputusan Lead.';
  if (c.shipment?.qcHandoverAt) return 'Sudah diserahkan lagi, menunggu di-scan QC.';
  return 'Kalau ketemu, serahkan lagi lewat Handover QC.';
}

function ResolveForm({ item, onDone, onCancel }: {
  item: QcRejectionCase;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const options = LEAD_RESOLUTIONS.filter((r) => !item.arrivedShipmentId || isVoided(r));
  const [resolution, setResolution] = useState('');
  const [correctRmaNumber, setCorrectRmaNumber] = useState('');
  const [bacNumber, setBacNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      onDone(await postAction(item.id, { action: 'RESOLVE', resolution, correctRmaNumber, bacNumber, notes }));
    } catch (err) {
      setError((err as Error).message);
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3 max-w-2xl">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label htmlFor={`resolution-${item.id}`} className="flex items-center min-h-[22px] text-xs font-semibold text-slate-700">
            Keterangan<span className="text-rose-500 ml-0.5">*</span>
          </label>
          <select
            id={`resolution-${item.id}`}
            required
            value={resolution}
            onChange={(e) => setResolution(e.target.value)}
            className="w-full h-9 px-3 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]"
          >
            <option value="" disabled>Pilih keterangan</option>
            {options.map((r) => <option key={r} value={r}>{QC_RESOLUTION_LABELS[r]}</option>)}
          </select>
        </div>
        {resolution === 'MISINPUT' && (
          <Input
            id={`correct-rma-${item.id}`}
            label="RMA yang benar (opsional)"
            maxLength={100}
            value={correctRmaNumber}
            onChange={(e) => setCorrectRmaNumber(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          />
        )}
        {resolution === 'LOST' && (
          <Input
            id={`bac-${item.id}`}
            label="Nomor BAC"
            required
            minLength={3}
            maxLength={60}
            value={bacNumber}
            onChange={(e) => setBacNumber(e.target.value)}
          />
        )}
      </div>
      <Input id={`notes-${item.id}`} label="Catatan (opsional)" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <p className="text-xs text-slate-600">
        {resolution === 'LOST'
          ? 'RMA dinyatakan hilang dan hanya bisa diterima lagi dengan izin Lead.'
          : 'Kedatangan ini dibatalkan dan tidak dihitung. Kasusnya tetap tersimpan di sini.'}{' '}
        Keputusan tidak bisa diubah.
      </p>
      {error && <p role="alert" className="text-xs font-medium text-rose-700">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" isLoading={submitting}>Simpan Keputusan</Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={submitting}>Batal</Button>
      </div>
    </form>
  );
}

export function QcRejectionsTab({ cases, canResolve }: { cases: QcRejectionCase[]; canResolve: boolean }) {
  const router = useRouter();
  const [status, setStatus] = useUrlTab<Status>('case', ['OPEN', 'SOLVED'], 'OPEN');
  const [search, setSearch] = useState('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const q = search.trim().toLowerCase();
  const matches = cases.filter(
    (c) =>
      !q ||
      [c.returnOrder.rmaNumber, c.trackingNumber, c.qcManifest.manifestNumber, c.correctRmaNumber, c.inputBy.name]
        .some((v) => v?.toLowerCase().includes(q))
  );
  const rows = matches.filter((c) => c.status === status);

  const handleDone = (message: string) => {
    setResolvingId(null);
    setFeedback({ ok: true, message });
    router.refresh();
  };

  const approveReArrival = async (c: QcRejectionCase) => {
    setApprovingId(c.id);
    try {
      handleDone(await postAction(c.id, { action: 'APPROVE_RE_ARRIVAL' }));
    } catch (err) {
      setFeedback({ ok: false, message: (err as Error).message });
    } finally {
      setApprovingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {feedback && (
        <p
          role="status"
          className={clsx(
            'p-3 rounded-md border text-xs',
            feedback.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'
          )}
        >
          {feedback.message}
        </p>
      )}

      <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50/50 flex flex-wrap items-center gap-3">
          <input
            aria-label="Cari kasus"
            placeholder="Cari RMA, AWB, manifest, atau petugas..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-[220px] max-w-sm h-9 px-3 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]"
          />
          <div className="flex gap-1 p-1 rounded bg-slate-100 border border-slate-200 text-xs">
            {(['OPEN', 'SOLVED'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={status === s}
                onClick={() => setStatus(s)}
                className={clsx('px-3 py-1.5 rounded font-medium', status === s ? 'bg-[#0A66C2] text-white' : 'text-slate-600 hover:text-slate-900')}
              >
                {STATUS_LABELS[s]} ({matches.filter((c) => c.status === s).length})
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                {['RMA', 'Manifest', 'Diinput & Diserahkan', 'Ditolak QC', status === 'OPEN' ? 'Langkah Berikutnya' : 'Penyelesaian'].map((h) => (
                  <th key={h} className="py-3 px-4 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    {q ? 'Tidak ada kasus yang cocok.' : status === 'OPEN' ? 'Tidak ada paket yang sedang diinvestigasi.' : 'Belum ada kasus yang selesai.'}
                  </td>
                </tr>
              )}
              {rows.map((c) => (
                <React.Fragment key={c.id}>
                  <tr className="align-top">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <Link href={`/rma/${encodeURIComponent(c.returnOrder.rmaNumber)}`} className="font-mono font-bold text-sm text-[#0A66C2] hover:underline">
                        {c.returnOrder.rmaNumber}
                      </Link>
                      <p className="mt-0.5 font-mono text-slate-500">{c.trackingNumber}</p>
                      {c.shipmentType !== 'MAIN' && <p className="mt-0.5 text-slate-500">Kedatangan ulang</p>}
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap">{c.qcManifest.manifestNumber}</td>
                    <td className="py-3 px-4">
                      <p>Input: <strong className="text-slate-900">{c.inputBy.name}</strong></p>
                      <p className="text-slate-500">{format(c.arrivedAt)}</p>
                      <p className="mt-1">Serah: {c.handedOverBy.name}</p>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <p><strong className="text-slate-900">{c.rejectedBy.name}</strong></p>
                      <p className="text-slate-500">{format(c.rejectedAt)}</p>
                      <p className="mt-1 break-words">{c.reason}</p>
                    </td>
                    <td className="py-3 px-4 max-w-sm space-y-1">
                      {c.status === 'OPEN' ? (
                        <>
                          <p>{nextStep(c)}</p>
                          {canResolve && resolvingId !== c.id && isAwaitingDecision(c) && (
                            <Button type="button" size="sm" variant="outline" onClick={() => setResolvingId(c.id)}>Selesaikan</Button>
                          )}
                        </>
                      ) : (
                        <>
                          <p className="font-semibold text-slate-900">{c.resolution && QC_RESOLUTION_LABELS[c.resolution]}</p>
                          {c.correctRmaNumber && <p>Seharusnya <span className="font-mono">{c.correctRmaNumber}</span></p>}
                          {c.bacNumber && <p>BAC <span className="font-mono">{c.bacNumber}</span></p>}
                          {c.resolutionNotes && <p className="break-words">{c.resolutionNotes}</p>}
                          <p className="text-slate-500">{c.resolvedBy?.name}, {c.resolvedAt && format(c.resolvedAt)}</p>
                          {c.reArrivalApprovedAt && (
                            <p className="text-slate-500">Boleh diterima lagi, izin {c.reArrivalApprovedBy?.name}</p>
                          )}
                          {canResolve && c.resolution === 'LOST' && !c.reArrivalApprovedAt && (
                            <Button type="button" size="sm" variant="outline" isLoading={approvingId === c.id} onClick={() => approveReArrival(c)}>
                              Izinkan Diterima Lagi
                            </Button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                  {resolvingId === c.id && (
                    <tr>
                      <td colSpan={5} className="px-4 pb-4">
                        <ResolveForm item={c} onDone={handleDone} onCancel={() => setResolvingId(null)} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
