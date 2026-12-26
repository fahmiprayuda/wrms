'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { AlertTriangle, CheckCircle2, ScanBarcode, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { matchScan, readWeightField, toKg, weightProblem } from '@/lib/sc-handover';
import { formatKg } from '@/lib/surat-jalan';
import type { ReadyScOrder } from '@/types/views';

const DRAFT_KEY = 'wrms_qc_handover_draft_v2';
const inputClass =
  'h-9 px-3 rounded border border-slate-300 bg-white text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]';
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

/** RMA yang ikut diserahkan beserta isi kolom beratnya. Berat kosong berarti tidak ditimbang. */
type Picks = Record<string, string>;

interface ScHandoverTabProps {
  entries: ReadyScOrder[];
  receivers: { id: string; name: string }[];
  onDone: () => void;
}

/** Pilih barang, isi berat, dan serahkan ke Stock Control dalam satu tab (Issue #94). */
export function ScHandoverTab({ entries: allEntries, receivers, onDone }: ScHandoverTabProps) {
  const [picks, setPicks] = useState<Picks>({});
  const [notes, setNotes] = useState('');
  const [receiverId, setReceiverId] = useState('');
  const [scan, setScan] = useState('');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  /** Objek baru setiap kali, supaya baris yang sama bisa difokuskan lagi. */
  const [focusTarget, setFocusTarget] = useState<{ orderId: string } | null>(null);
  /** RMA yang baru diserahkan disembunyikan sambil menunggu data server diperbarui. */
  const [handed, setHanded] = useState<{ from: ReadyScOrder[]; ids: Set<string> } | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const weightRefs = useRef(new Map<string, HTMLInputElement>());

  const entries = handed?.from === allEntries ? allEntries.filter((e) => !handed.ids.has(e.orderId)) : allEntries;
  const chosen = entries.filter((e) => e.orderId in picks);
  const unweighed = chosen.filter((e) => !picks[e.orderId].trim()).length;
  const totalKg = chosen.reduce((sum, e) => sum + (weightProblem(picks[e.orderId]) ? 0 : (toKg(picks[e.orderId]) ?? 0)), 0);
  const query = search.trim().toLowerCase();
  const visible = entries.filter((e) =>
    [e.rmaNumber, ...e.awbs, ...e.items.flatMap((i) => [i.sku, i.productName])].some((v) => v.toLowerCase().includes(query))
  );
  const allVisiblePicked = visible.length > 0 && visible.every((e) => e.orderId in picks);

  // Draft hanya ada di browser, jadi dipulihkan setelah mount.
  useEffect(() => {
    try {
      const draft = JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? 'null');
      const ready = new Set(allEntries.map((e) => e.orderId));
      const saved = Object.entries((draft?.picks ?? {}) as Picks).filter(([id, kg]) => ready.has(id) && typeof kg === 'string');
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lihat komentar di atas
      setPicks(Object.fromEntries(saved));
      if (typeof draft?.notes === 'string') setNotes(draft.notes);
    } catch {
      // Draft rusak atau penyimpanan diblokir: mulai dari kosong.
    }
    setDraftLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hanya saat halaman dibuka
  }, []);

  useEffect(() => {
    if (!draftLoaded) return;
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ picks, notes }));
    } catch {
      // Penyimpanan penuh atau diblokir: tetap jalan tanpa draft.
    }
  }, [draftLoaded, picks, notes]);

  // Baris yang di-scan bisa baru tampil setelah pencarian dikosongkan, jadi fokus menunggu render.
  useEffect(() => {
    const input = focusTarget && weightRefs.current.get(focusTarget.orderId);
    input?.focus();
    input?.select();
  }, [focusTarget]);

  const setWeight = (orderId: string, weight: string) => {
    setPicks((prev) => ({ ...prev, [orderId]: weight }));
    setConfirming(false);
  };
  const pick = (orderId: string) => {
    setPicks((prev) => ({ ...prev, [orderId]: prev[orderId] ?? '' }));
    setConfirming(false);
    setFocusTarget({ orderId });
  };
  const unpick = (ids: string[]) => {
    setPicks((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))));
    setConfirming(false);
  };

  const pickByCode = (code: string) => {
    const result = matchScan(entries, code);
    if ('entry' in result) {
      setMessage(null);
      setSearch('');
      pick(result.entry.orderId);
    } else {
      setMessage({ ok: false, text: result.message });
      scanRef.current?.focus();
    }
  };

  const handleScan = (e: React.FormEvent) => {
    e.preventDefault();
    const code = scan.trim();
    setScan('');
    if (code) pickByCode(code);
  };

  const handleWeightEnter = (entry: ReadyScOrder, input: HTMLInputElement) => {
    const { weight, scanned } = readWeightField(input.value, entries.flatMap((e) => [e.rmaNumber, ...e.awbs]));
    if (scanned) {
      setWeight(entry.orderId, weight);
      pickByCode(scanned);
      return;
    }
    const problem = weightProblem(weight);
    setMessage(problem ? { ok: false, text: `${entry.rmaNumber}: ${problem}` } : null);
    if (problem) input.select();
    else scanRef.current?.focus();
  };

  const submit = async () => {
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await fetch('/api/warehouse-handover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          receivedByScId: receiverId,
          notes,
          items: chosen.map((e) => ({ orderId: e.orderId, weightKg: toKg(picks[e.orderId]) })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal membuat manifest serah terima.');
      setHanded({ from: allEntries, ids: new Set(chosen.map((e) => e.orderId)) });
      setPicks({});
      setNotes('');
      setReceiverId('');
      setMessage({ ok: true, text: json.message });
      onDone();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
    } finally {
      setSubmitting(false);
      setConfirming(false);
    }
  };

  const handleSubmit = () => {
    const invalid = chosen.find((e) => weightProblem(picks[e.orderId]));
    if (invalid) {
      setMessage({ ok: false, text: `${invalid.rmaNumber}: ${weightProblem(picks[invalid.orderId])}` });
      setSearch('');
      setFocusTarget({ orderId: invalid.orderId });
    } else if (unweighed > 0 && !confirming) {
      setConfirming(true);
    } else {
      submit();
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg border border-slate-200 p-4 space-y-3">
        <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
          <form onSubmit={handleScan} className="space-y-2">
            <label htmlFor="sc-handover-scan" className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <ScanBarcode className="w-4 h-4 text-[#0A66C2]" />
              Scan No RMA / AWB
            </label>
            <input
              id="sc-handover-scan"
              ref={scanRef}
              autoComplete="off"
              value={scan}
              onChange={(e) => setScan(e.target.value)}
              placeholder="Scan lalu Enter"
              className={clsx(inputClass, 'w-full h-10 font-mono text-sm')}
            />
          </form>
          <div className="space-y-2">
            <label htmlFor="sc-handover-search" className="flex h-4 items-center text-xs font-bold text-slate-800">
              Cari di daftar
            </label>
            <input
              id="sc-handover-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="RMA, AWB, produk, atau SKU"
              className={clsx(inputClass, 'w-full h-10')}
            />
          </div>
        </div>
        <p className="text-xs text-slate-600">
          Setelah scan, isi berat lalu Enter, atau langsung scan barang berikutnya bila tidak ditimbang.
        </p>
        {message && (
          <div
            role={message.ok ? 'status' : 'alert'}
            className={clsx(
              'flex items-start gap-2 px-3 py-2 rounded-md text-xs border',
              message.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'
            )}
          >
            {message.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>{message.text}</span>
          </div>
        )}
      </div>

      <div className="bg-white rounded-lg border border-slate-200">
        {/* Tinggi daftar dibatasi supaya kolom scan dan tombol Serahkan tetap terlihat bersamaan. */}
        <div className="max-h-[55vh] overflow-auto rounded-t-lg">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600">
              <tr>
                <th className="py-2.5 px-3 w-8">
                  <input
                    type="checkbox"
                    className="w-4 h-4 align-middle"
                    aria-label="Pilih semua yang tampil"
                    checked={allVisiblePicked}
                    disabled={visible.length === 0}
                    onChange={() => {
                      if (allVisiblePicked) return unpick(visible.map((e) => e.orderId));
                      setPicks((prev) => ({ ...Object.fromEntries(visible.map((e) => [e.orderId, ''])), ...prev }));
                      setConfirming(false);
                    }}
                  />
                </th>
                {['No RMA', 'Produk', 'Qty', 'Storage', 'Catatan QC', 'Selesai QC', 'Berat (kg)'].map((h) => (
                  <th key={h} className="py-2.5 px-3 font-semibold whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {visible.map((entry) => {
                const picked = entry.orderId in picks;
                const weight = picks[entry.orderId] ?? '';
                return (
                  <tr key={entry.orderId} className={clsx('align-top', picked && 'bg-blue-50/60')}>
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        className="w-4 h-4"
                        aria-label={`Serahkan ${entry.rmaNumber}`}
                        checked={picked}
                        onChange={() => (picked ? unpick([entry.orderId]) : pick(entry.orderId))}
                      />
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <Link
                        href={`/rma/${encodeURIComponent(entry.rmaNumber)}`}
                        className="font-mono font-bold text-[#0A66C2] hover:underline"
                      >
                        {entry.rmaNumber}
                      </Link>
                      {entry.arrivalCount > 1 && (
                        <div className="text-[10px] font-semibold text-amber-800">{entry.arrivalCount} kedatangan digabung</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 min-w-44">
                      {entry.items.map((i) => (
                        <div key={i.id}>
                          <div className="font-medium">{i.productName}</div>
                          <div className="font-mono text-[10px] text-slate-500">{i.sku}</div>
                        </div>
                      ))}
                    </td>
                    <td className="py-2.5 px-3 font-bold">{entry.quantity}</td>
                    <td className="py-2.5 px-3 font-semibold whitespace-nowrap">
                      {[...new Set(entry.items.map((i) => i.storage ?? '-'))].join(', ')}
                    </td>
                    <td className="py-2.5 px-3 max-w-56 break-words">
                      {entry.items.map((i) => i.notes).filter(Boolean).join(' · ') || '-'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {dateTime.format(new Date(entry.inspectedAt))}
                      <div className="text-[10px] text-slate-500">{entry.inspectorName}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        ref={(el) => {
                          if (el) weightRefs.current.set(entry.orderId, el);
                          else weightRefs.current.delete(entry.orderId);
                        }}
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={`Berat ${entry.rmaNumber} (kg)`}
                        aria-invalid={weightProblem(weight) !== null}
                        placeholder="Opsional"
                        value={weight}
                        onChange={(e) => setWeight(entry.orderId, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          handleWeightEnter(entry, e.currentTarget);
                        }}
                        className={clsx(
                          inputClass,
                          'w-24 font-mono scroll-my-12',
                          weightProblem(weight) && 'not-focus:border-rose-500 not-focus:bg-rose-50'
                        )}
                      />
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    {entries.length === 0
                      ? 'Tidak ada barang yang menunggu diserahkan ke Stock Control.'
                      : 'Tidak ada barang yang cocok dengan pencarian.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-b-lg border-t border-slate-200 bg-white text-xs">
          <select
            aria-label="Penerima Stock Control"
            value={receiverId}
            onChange={(e) => setReceiverId(e.target.value)}
            className={clsx(inputClass, 'w-56')}
          >
            <option value="">Pilih penerima SC...</option>
            {receivers.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
          <input
            aria-label="Catatan manifest"
            placeholder="Catatan (opsional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={clsx(inputClass, 'flex-1 min-w-40')}
          />
          {receivers.length === 0 && (
            <span className="text-rose-700">Belum ada Operator atau Warehouse Lead lain yang aktif.</span>
          )}
          {confirming ? (
            <>
              <span className="text-slate-700">
                <strong>{unweighed} RMA</strong> belum ditimbang. Tetap serahkan?
              </span>
              <Button variant="ghost" onClick={() => setConfirming(false)} disabled={submitting}>Batal</Button>
              <Button onClick={submit} isLoading={submitting} disabled={!receiverId}>Ya, Serahkan</Button>
            </>
          ) : (
            <Button onClick={handleSubmit} isLoading={submitting} disabled={!receiverId || chosen.length === 0}>
              <Send className="w-4 h-4 mr-1.5" />
              Serahkan ({chosen.length} RMA{totalKg > 0 && ` · ${formatKg(totalKg)}`})
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
