'use client';

import React, { useState } from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BoxTag } from '@/components/ui/box-cell';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';
import { withBoxmates } from '@/lib/sc-box';
import type { InstructionItemRow } from '@/services/rl-instruction-service';
import { InstructionForm, type InstructionDetails } from './instruction-form';
import { TicketTable, fieldClass, type TicketRow } from './ticket-table';

interface ImportPreview {
  valid: { row: number; label: string; instruction: unknown }[];
  errors: { row: number; rmaNumber: string; message: string }[];
}

interface WaitingList {
  items: InstructionItemRow[];
  total: number;
}

const WAITING_FILTERS = ['ALL', 'GRADED'] as const;
type WaitingFilter = (typeof WAITING_FILTERS)[number];
const WAITING_LABELS: Record<WaitingFilter, string> = { ALL: 'Semua', GRADED: 'Sudah dinilai QC' };

interface Props {
  waiting: Record<WaitingFilter, WaitingList>;
  tickets: TicketRow[];
  bins: string[];
  canManage: boolean;
}

const card = 'p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3';
const DAY_MS = 24 * 60 * 60 * 1000;

const ageInDays = (iso: string | null) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / DAY_MS) : null);

function ItemTable({
  items,
  selected,
  onToggle,
  showAge,
}: {
  items: InstructionItemRow[];
  selected: Map<string, InstructionItemRow>;
  onToggle?: (item: InstructionItemRow) => void;
  showAge?: boolean;
}) {
  return (
    <div className="overflow-x-auto border border-slate-200 rounded-md">
      <table className="w-full text-xs text-left">
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            {[onToggle ? 'Pilih' : null, 'RMA / AWB', 'Barang', 'Qty', 'Posisi', showAge ? 'Umur' : 'Keterangan']
              .filter(Boolean)
              .map((h) => <th key={h} className="py-2 px-3 font-semibold">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-slate-800">
          {items.map((item) => (
            <tr key={item.returnItemId} className={clsx(item.ineligibleReason && 'text-slate-400')}>
              {onToggle && (
                <td className="py-2 px-3">
                  <input
                    type="checkbox"
                    aria-label={`Pilih ${item.rmaNumber} ${item.sku}`}
                    disabled={Boolean(item.ineligibleReason)}
                    checked={selected.has(item.returnItemId)}
                    onChange={() => onToggle(item)}
                  />
                </td>
              )}
              <td className="py-2 px-3 font-mono">
                {item.rmaNumber}
                <BoxTag box={item.box} rmaNumber={item.rmaNumber} inline />
                <OriginTag origin={item.origin} />
                <div className="text-slate-500">{item.trackingNumber}</div>
              </td>
              <td className="py-2 px-3">
                {item.productName}
                <div className="text-slate-500">{item.sku}</div>
              </td>
              <td className="py-2 px-3">{item.quantity}<PcsNote item={item} /></td>
              <td className="py-2 px-3">
                {item.location}
                {item.storage && <div className="text-slate-500">{item.storage}</div>}
              </td>
              <td className="py-2 px-3">
                {showAge
                  ? ageInDays(item.receivedAt) === null ? '-' : `${ageInDays(item.receivedAt)} hari`
                  : item.ineligibleReason ?? 'Bisa diberi instruksi'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReverseLogisticClientView({ waiting, tickets, bins, canManage }: Props) {
  const router = useRouter();
  const [tab, setTab] = useUrlTab('tab', canManage ? ['waiting', 'create', 'tickets'] : ['waiting', 'tickets'], 'waiting');
  const [waitingFilter, setWaitingFilter] = useUrlTab<WaitingFilter>('qc', WAITING_FILTERS, 'ALL');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<InstructionItemRow[] | null>(null);
  const [selected, setSelected] = useState(new Map<string, InstructionItemRow>());
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setNotice(null);
    try {
      await task();
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function request(url: string, init?: RequestInit) {
    const res = await fetch(url, init);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    return json;
  }

  const create = (instructions: unknown[]) =>
    run(async () => {
      const json = await request('/api/reverse-logistic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instructions }),
      });
      setNotice({ ok: true, text: json.message });
      setSelected(new Map());
      setResults(null);
      setPreview(null);
      router.refresh();
    });

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const json = await request(`/api/reverse-logistic?search=${encodeURIComponent(query)}`);
      const found: InstructionItemRow[] = json.data;
      setResults(found);
      // Semua barang dalam RMA yang dicari langsung tercentang; RL tinggal uncheck.
      setSelected((prev) => {
        const next = new Map(prev);
        found.filter((i) => !i.ineligibleReason).forEach((i) => next.set(i.returnItemId, i));
        return next;
      });
    });
  };

  /** Mencentang satu RMA ikut mencentang isi box-nya. Melepas centang hanya untuk RMA itu, lalu form menjelaskan akibatnya. */
  const toggleIn = (rows: InstructionItemRow[]) => (item: InstructionItemRow) =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.delete(item.returnItemId)) return next;
      withBoxmates([item], rows).filter((i) => !i.ineligibleReason).forEach((i) => next.set(i.returnItemId, i));
      return next;
    });

  const upload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    const body = new FormData();
    body.set('file', file);
    setPreview(null);
    void run(async () => {
      setPreview((await request('/api/reverse-logistic/import', { method: 'POST', body })).data);
    }).finally(() => {
      input.value = '';
    });
  };

  const submitSelected = (details: InstructionDetails) =>
    create([...selected.keys()].map((returnItemId) => ({ returnItemId, ...details })));

  const shown = waiting[waitingFilter];
  const tabs = [
    { key: 'waiting' as const, label: `Belum Ada Instruksi (${waiting.ALL.total})` },
    ...(canManage ? [{ key: 'create' as const, label: 'Buat Instruksi' }] : []),
    { key: 'tickets' as const, label: `Daftar Tiket (${tickets.length})` },
  ];

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="p-5 pb-0 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Reverse Logistic</h1>
          <p className="text-xs text-slate-500 mt-1">
            Semua barang di gudang menunggu instruksi dari sini. Tanpa instruksi, barang tidak keluar.
          </p>
        </div>
        <div className="flex gap-2">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={clsx(
                'pb-2.5 px-3 text-xs font-semibold border-b-2',
                tab === t.key ? 'border-[#0A66C2] text-[#0A66C2]' : 'border-transparent text-slate-500'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <p role="alert" className={clsx('text-xs font-medium', notice.ok ? 'text-emerald-700' : 'text-rose-700')}>
          {notice.text}
        </p>
      )}

      {tab === 'waiting' && (
        <div className={card}>
          <div role="group" aria-label="Filter barang" className="flex gap-1.5">
            {WAITING_FILTERS.map((key) => (
              <Button
                key={key}
                size="sm"
                variant={waitingFilter === key ? 'primary' : 'outline'}
                aria-pressed={waitingFilter === key}
                onClick={() => setWaitingFilter(key)}
              >
                {WAITING_LABELS[key]} ({waiting[key].total})
              </Button>
            ))}
          </div>
          {shown.total > shown.items.length && (
            <p className="text-xs text-slate-500">Menampilkan {shown.items.length} barang terlama dari {shown.total}.</p>
          )}
          <ItemTable items={shown.items} selected={selected} onToggle={canManage ? toggleIn(shown.items) : undefined} showAge />
          {shown.items.length === 0 && (
            <p className="text-xs text-slate-500">
              {waitingFilter === 'GRADED' ? 'Tidak ada barang yang sudah dinilai dan menunggu instruksi.' : 'Semua barang sudah punya instruksi.'}
            </p>
          )}
        </div>
      )}

      {tab === 'create' && canManage && (
        <>
          <div className={card}>
            <h2 className="text-sm font-bold text-slate-900">Cari & pilih</h2>
            <form onSubmit={search} className="flex gap-2">
              <input
                className={clsx(fieldClass, 'w-72')}
                placeholder="No RMA atau AWB (min. 3 karakter)"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <Button type="submit" variant="outline" disabled={busy || query.trim().length < 3}>Cari</Button>
            </form>
            {results && results.length === 0 && <p className="text-xs text-slate-500">Tidak ditemukan.</p>}
            {results && results.length > 0 && <ItemTable items={results} selected={selected} onToggle={toggleIn(results)} />}
          </div>

          <div className={card}>
            <h2 className="text-sm font-bold text-slate-900">Upload Excel (banyak barang)</h2>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- unduhan file dari API */}
              <a href="/api/reverse-logistic/template" className="inline-flex items-center gap-1.5 font-semibold text-[#0A66C2]">
                <Download className="w-3.5 h-3.5" /> Unduh Template
              </a>
              <input type="file" accept=".xlsx" aria-label="File instruksi" onChange={upload} disabled={busy} />
            </div>
            {preview && (
              <div className="space-y-2 text-xs">
                <p><strong>{preview.valid.length}</strong> barang siap dibuat tiket, <strong>{preview.errors.length}</strong> baris ditolak.</p>
                {preview.errors.length > 0 && (
                  <ul className="max-h-40 overflow-y-auto text-rose-700">
                    {preview.errors.map((e, i) => (
                      <li key={i}>Baris {e.row} ({e.rmaNumber || '-'}): {e.message}</li>
                    ))}
                  </ul>
                )}
                {preview.valid.length > 0 && (
                  <>
                    <ul className="max-h-40 overflow-y-auto text-slate-600">
                      {preview.valid.map((v, i) => <li key={i}>Baris {v.row}: {v.label}</li>)}
                    </ul>
                    <Button disabled={busy} onClick={() => create(preview.valid.map((v) => v.instruction))}>
                      Buat {preview.valid.length} tiket
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* Form instruksi untuk barang yang dicentang, dari tab mana pun. */}
      {canManage && tab !== 'tickets' && selected.size > 0 && (
        <div className={card}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Instruksi untuk barang terpilih</h2>
            <button type="button" className="text-xs text-slate-500 underline" onClick={() => setSelected(new Map())}>
              Kosongkan pilihan
            </button>
          </div>
          <p className="text-xs text-slate-500">
            {[...selected.values()].slice(0, 8).map((i) => `${i.rmaNumber}/${i.sku}${i.origin ? ` (${i.origin})` : ''}`).join(', ')}
            {selected.size > 8 && `, +${selected.size - 8} lagi`}
          </p>
          <InstructionForm
            items={[...selected.values()]}
            bins={bins}
            busy={busy}
            onSubmit={submitSelected}
            onRemove={(ids) => setSelected((prev) => new Map([...prev].filter(([id]) => !ids.includes(id))))}
          />
        </div>
      )}

      {tab === 'tickets' && <TicketTable tickets={tickets} mode="rl" canAct={canManage} />}
    </div>
  );
}
