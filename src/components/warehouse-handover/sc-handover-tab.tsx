'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { AlertTriangle, CheckCircle2, ScanBarcode, Send } from 'lucide-react';
import { ActionNotice, useCanPerform } from '@/components/ui/action-gate';
import { Button } from '@/components/ui/button';
import { BoxCell } from '@/components/ui/box-cell';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';
import { ScanChoices } from '@/components/ui/scan-choices';
import { ReQcTag } from '@/components/warehouse-handover/re-qc-tag';
import {
  HANDOVER_FILTERS,
  matchScan,
  matchesHandoverFilter,
  parseHandoverDraft,
  readWeightField,
  toKg,
  weightProblem,
  type HandoverFilter,
} from '@/lib/sc-handover';
import { boxGroups, chosenBoxes, chosenBoxOf, joinableEntries, joinBox, leaveBox, type BoxChoices } from '@/lib/sc-box';
import { formatKg } from '@/lib/surat-jalan';
import type { ReadyScOrder } from '@/types/views';

const DRAFT_KEY = 'wrms_qc_handover_draft_v2';
const inputClass =
  'h-9 px-3 rounded border border-slate-300 bg-white text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]';
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

const FILTER_LABELS: Record<HandoverFilter, string> = {
  ALL: 'Semua',
  UNPICKED: 'Belum dicentang',
  UNWEIGHED: 'Belum ditimbang',
};

/** Nama baris, dibedakan dari barang lain dengan RMA yang sama. */
const nameOf = (entry: ReadyScOrder) => [entry.rmaNumber, entry.origin].filter(Boolean).join(' ');

interface ScHandoverTabProps {
  entries: ReadyScOrder[];
  receivers: { id: string; name: string }[];
  onDone: () => void;
}

/** Pilih barang, isi berat, dan serahkan ke Stock Control dalam satu tab (Issue #94). */
export function ScHandoverTab({ entries: allEntries, receivers, onDone }: ScHandoverTabProps) {
  const canAct = useCanPerform('HANDOVER_TO_SC');
  /** Barang yang ikut diserahkan. */
  const [picked, setPicked] = useState<Set<string>>(new Set());
  /** Isi kolom berat per barang. Tetap ada saat centangnya dilepas (Issue #99). */
  const [weights, setWeights] = useState<Record<string, string>>({});
  /** Tanda satu box yang diubah QC (Issue #123). */
  const [boxChoices, setBoxChoices] = useState<BoxChoices>({});
  const [filter, setFilter] = useState<HandoverFilter>('ALL');
  /** Baris yang sedang dikerjakan tetap tampil walaupun sudah tidak cocok dengan filter. */
  const [activeId, setActiveId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [receiverId, setReceiverId] = useState('');
  const [scan, setScan] = useState('');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  /** Barang-barang yang cocok dengan kode terakhir, menunggu petugas memilih. */
  const [choices, setChoices] = useState<ReadyScOrder[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  /** Objek baru setiap kali, supaya baris yang sama bisa difokuskan lagi. */
  const [focusTarget, setFocusTarget] = useState<{ returnItemId: string } | null>(null);
  /** Barang yang baru diserahkan disembunyikan sambil menunggu data server diperbarui. */
  const [handed, setHanded] = useState<{ from: ReadyScOrder[]; ids: Set<string> } | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const weightRefs = useRef(new Map<string, HTMLInputElement>());

  const entries = handed?.from === allEntries ? allEntries.filter((e) => !handed.ids.has(e.returnItemId)) : allEntries;
  const weightOf = (returnItemId: string) => weights[returnItemId] ?? '';
  const chosen = entries.filter((e) => picked.has(e.returnItemId));
  const boxes = chosenBoxes(chosen, boxChoices);
  const unweighed = chosen.filter((e) => !weightOf(e.returnItemId).trim()).length;
  const totalKg = chosen.reduce(
    (sum, e) => sum + (weightProblem(weightOf(e.returnItemId)) ? 0 : (toKg(weightOf(e.returnItemId)) ?? 0)),
    0
  );
  const matchesFilter = (e: ReadyScOrder, f: HandoverFilter) =>
    matchesHandoverFilter(f, picked.has(e.returnItemId), weightOf(e.returnItemId));
  const query = search.trim().toLowerCase();
  const visible = entries.filter(
    (e) =>
      (matchesFilter(e, filter) || e.returnItemId === activeId) &&
      [e.rmaNumber, ...e.awbs, ...e.items.flatMap((i) => [i.sku, i.productName])].some((v) => v.toLowerCase().includes(query))
  );
  const allVisiblePicked = visible.length > 0 && visible.every((e) => picked.has(e.returnItemId));

  // Draft hanya ada di browser, jadi dipulihkan setelah mount.
  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(DRAFT_KEY);
    } catch {
      // Penyimpanan diblokir: mulai dari kosong.
    }
    const draft = parseHandoverDraft(raw, allEntries.map((e) => e.returnItemId));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lihat komentar di atas
    setPicked(new Set(draft.picked));
    setWeights(draft.weights);
    setBoxChoices(draft.boxes);
    setNotes(draft.notes);
    setDraftLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hanya saat halaman dibuka
  }, []);

  useEffect(() => {
    if (!draftLoaded) return;
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ picked: [...picked], weights, boxes: boxChoices, notes }));
    } catch {
      // Penyimpanan penuh atau diblokir: tetap jalan tanpa draft.
    }
  }, [draftLoaded, picked, weights, boxChoices, notes]);

  // Baris yang di-scan bisa baru tampil setelah pencarian dikosongkan, jadi fokus menunggu render.
  useEffect(() => {
    const input = focusTarget && weightRefs.current.get(focusTarget.returnItemId);
    input?.focus();
    input?.select();
  }, [focusTarget]);

  const addPicks = (ids: string[]) => {
    setPicked((prev) => new Set([...prev, ...ids]));
    setConfirming(false);
  };
  const unpick = (ids: string[]) => {
    setPicked((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
    setConfirming(false);
  };
  const setWeight = (returnItemId: string, weight: string) => {
    setWeights((prev) => ({ ...prev, [returnItemId]: weight }));
    setConfirming(false);
    if (weight.trim()) addPicks([returnItemId]);
  };
  const pick = (returnItemId: string) => {
    addPicks([returnItemId]);
    setActiveId(returnItemId);
    setFocusTarget({ returnItemId });
  };
  const changeFilter = (next: HandoverFilter) => {
    setFilter(next);
    setActiveId(null);
  };

  const pickEntry = (entry: ReadyScOrder) => {
    setMessage(null);
    setChoices([]);
    if (!visible.includes(entry)) {
      setSearch('');
      setFilter('ALL');
    }
    pick(entry.returnItemId);
  };

  const pickByCode = (code: string) => {
    const result = matchScan(entries, code);
    setChoices('choices' in result ? result.choices : []);
    if ('entry' in result) {
      pickEntry(result.entry);
    } else if ('choices' in result) {
      setMessage(null);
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
      setWeight(entry.returnItemId, weight);
      pickByCode(scanned);
      return;
    }
    const problem = weightProblem(weight);
    setMessage(problem ? { ok: false, text: `${entry.rmaNumber}: ${problem}` } : null);
    if (problem) {
      input.select();
    } else {
      setActiveId(null);
      scanRef.current?.focus();
    }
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
          items: chosen.map((e) => ({ returnItemId: e.returnItemId, weightKg: toKg(weightOf(e.returnItemId)) })),
          boxes: boxGroups(chosen, boxChoices),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal membuat manifest serah terima.');
      const ids = new Set(chosen.map((e) => e.returnItemId));
      setHanded({ from: allEntries, ids });
      setPicked(new Set());
      const withoutHanded = (prev: Record<string, string>) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.has(id)));
      setWeights(withoutHanded);
      setBoxChoices(withoutHanded);
      changeFilter('ALL');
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
    const invalid = chosen.find((e) => weightProblem(weightOf(e.returnItemId)));
    if (invalid) {
      setMessage({ ok: false, text: `${invalid.rmaNumber}: ${weightProblem(weightOf(invalid.returnItemId))}` });
      setSearch('');
      changeFilter('ALL');
      setFocusTarget({ returnItemId: invalid.returnItemId });
    } else if (unweighed > 0 && !confirming) {
      setConfirming(true);
    } else {
      submit();
    }
  };

  return (
    <div className="space-y-4">
      <ActionNotice action="HANDOVER_TO_SC" />
      <div className="bg-white rounded-lg border border-slate-200 p-4 space-y-3">
        <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
          <form onSubmit={handleScan} className="space-y-2">
            <label htmlFor="sc-handover-scan" className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <ScanBarcode className="w-4 h-4 text-[#0A66C2]" />
              Scan No RMA / AWB
            </label>
            <input
              id="sc-handover-scan"
              disabled={!canAct}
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
          Setelah scan, isi berat lalu Enter, atau langsung scan barang berikutnya bila tidak ditimbang. Kolom Box menandai RMA yang
          masih satu box fisik: ubah bila box-nya sudah dipisah atau digabung.
        </p>
        {choices.length > 0 && (
          <ScanChoices
            text={`${choices[0].rmaNumber} punya ${choices.length} barang yang siap diserahkan. Pilih yang Anda pegang.`}
            choices={choices.map((e) => ({
              id: e.returnItemId,
              label: [e.origin ?? (e.isReQc ? 'QC Ulang' : 'Main'), e.items[0].storage, `${e.quantity} qty`].filter(Boolean).join(' · '),
            }))}
            onPick={(id) => pickEntry(choices.find((e) => e.returnItemId === id)!)}
            onCancel={() => {
              setChoices([]);
              scanRef.current?.focus();
            }}
          />
        )}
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
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 text-xs">
          <p className="text-sm text-slate-700" aria-live="polite">
            Dicentang <strong className="font-mono text-slate-900">{chosen.length}/{entries.length}</strong>
            <span className="mx-2 text-slate-400">·</span>
            Ditimbang <strong className="font-mono text-slate-900">{chosen.length - unweighed}/{chosen.length}</strong>
          </p>
          <div role="group" aria-label="Filter daftar" className="inline-flex rounded-md border border-slate-300 p-0.5">
            {HANDOVER_FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => changeFilter(f)}
                className={clsx(
                  'px-2.5 py-1.5 rounded font-semibold',
                  filter === f ? 'bg-[#0A66C2] text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {FILTER_LABELS[f]} ({entries.filter((e) => matchesFilter(e, f)).length})
              </button>
            ))}
          </div>
        </div>
        {/* Tinggi daftar dibatasi supaya kolom scan dan tombol Serahkan tetap terlihat bersamaan. */}
        <div className="max-h-[55vh] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600">
              <tr>
                <th className="py-2.5 px-3 w-8">
                  <input
                    type="checkbox"
                    className="w-4 h-4 align-middle"
                    aria-label="Pilih semua yang tampil"
                    checked={allVisiblePicked}
                    disabled={!canAct || visible.length === 0}
                    onChange={() => {
                      if (allVisiblePicked) return unpick(visible.map((e) => e.returnItemId));
                      addPicks(visible.map((e) => e.returnItemId));
                    }}
                  />
                </th>
                {['No RMA', 'Produk', 'Qty', 'Storage', 'Box', 'Catatan QC', 'Selesai QC', 'Berat (kg)'].map((h) => (
                  <th key={h} className="py-2.5 px-3 font-semibold whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {visible.map((entry) => {
                const isPicked = picked.has(entry.returnItemId);
                const weight = weightOf(entry.returnItemId);
                const invalid = isPicked && weightProblem(weight) !== null;
                return (
                  <tr key={entry.returnItemId} className={clsx('align-top', isPicked && 'bg-blue-50/60')}>
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        className="w-4 h-4"
                        aria-label={`Serahkan ${nameOf(entry)}`}
                        disabled={!canAct}
                        checked={isPicked}
                        onChange={() => (isPicked ? unpick([entry.returnItemId]) : pick(entry.returnItemId))}
                      />
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <Link
                        href={`/rma/${encodeURIComponent(entry.rmaNumber)}`}
                        className="font-mono font-bold text-[#0A66C2] hover:underline"
                      >
                        {entry.rmaNumber}
                      </Link>
                      {entry.isReQc && <ReQcTag />}
                      <OriginTag origin={entry.origin} />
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
                    <td className="py-2.5 px-3 font-bold">
                      {entry.quantity}
                      {entry.items.map((i) => <PcsNote key={i.id} item={i} />)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold whitespace-nowrap">
                      {[...new Set(entry.items.map((i) => i.storage ?? '-'))].join(', ')}
                    </td>
                    <td className="py-2.5 px-3 min-w-28">
                      <BoxCell
                        box={isPicked ? chosenBoxOf(entry, boxChoices, boxes) : null}
                        rmaNumber={entry.rmaNumber}
                        options={joinableEntries(entry, chosen, boxChoices).map((e) => ({ id: e.returnItemId, rmaNumber: e.rmaNumber, origin: e.origin }))}
                        disabled={!canAct || !isPicked}
                        onJoin={(id) => {
                          const target = chosen.find((e) => e.returnItemId === id);
                          if (target) setBoxChoices((prev) => joinBox(prev, entry, target));
                        }}
                        onLeave={() => setBoxChoices((prev) => leaveBox(prev, entry.returnItemId))}
                      />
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
                          if (el) weightRefs.current.set(entry.returnItemId, el);
                          else weightRefs.current.delete(entry.returnItemId);
                        }}
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={`Berat ${nameOf(entry)} (kg)`}
                        disabled={!canAct}
                        aria-invalid={invalid}
                        title={!isPicked && weight.trim() ? 'Belum dicentang, jadi tidak ikut diserahkan' : undefined}
                        placeholder="Opsional"
                        value={weight}
                        onFocus={() => setActiveId(entry.returnItemId)}
                        onChange={(e) => setWeight(entry.returnItemId, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          handleWeightEnter(entry, e.currentTarget);
                        }}
                        className={clsx(
                          inputClass,
                          'w-24 font-mono scroll-my-12',
                          !isPicked && 'not-focus:text-slate-500 not-focus:bg-slate-50',
                          invalid && 'not-focus:border-rose-500 not-focus:bg-rose-50'
                        )}
                      />
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    {entries.length === 0
                      ? 'Tidak ada barang yang menunggu diserahkan ke Stock Control.'
                      : query
                        ? 'Tidak ada barang yang cocok dengan pencarian.'
                        : filter === 'UNPICKED'
                          ? 'Semua barang sudah dicentang.'
                          : 'Semua barang yang dicentang sudah ditimbang.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <fieldset disabled={!canAct} className="min-w-0 flex flex-wrap items-center gap-3 px-4 py-3 rounded-b-lg border-t border-slate-200 bg-white text-xs">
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
                <strong>{unweighed} barang</strong> belum ditimbang. Tetap serahkan?
              </span>
              <Button variant="ghost" onClick={() => setConfirming(false)} disabled={submitting}>Batal</Button>
              <Button onClick={submit} isLoading={submitting} disabled={!receiverId}>Ya, Serahkan</Button>
            </>
          ) : (
            <Button onClick={handleSubmit} isLoading={submitting} disabled={!receiverId || chosen.length === 0}>
              <Send className="w-4 h-4 mr-1.5" />
              Serahkan ({chosen.length} barang{totalKg > 0 && ` · ${formatKg(totalKg)}`})
            </Button>
          )}
        </fieldset>
      </div>
    </div>
  );
}
