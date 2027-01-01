'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { AlertTriangle, CheckCircle2, ScanBarcode, X } from 'lucide-react';
import { ActionNotice, useCanPerform } from '@/components/ui/action-gate';
import { Button } from '@/components/ui/button';
import { DraftNotice } from '@/components/ui/draft-notice';
import { BoxTag } from '@/components/ui/box-cell';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';
import { ScNote } from '@/components/warehouse-handover/sc-note';
import {
    addItems,
    applyScan,
    binConflict,
    binProblem,
    EMPTY_PUTAWAY,
    findBin,
    isOtherStorage,
    parsePutawayDraft,
    type PutawayBin,
    type PutawayDraft,
    type ScanOutcome,
} from '@/lib/putaway';
import { withBoxmates } from '@/lib/sc-box';
import type { AwbPackage } from '@/lib/shared-awb';
import { BIN_TYPE_LABELS } from '@/lib/storage';
import { useFormDraft } from '@/lib/use-form-draft';
import { useUrlTab } from '@/lib/use-url-tab';
import type { PutawayItem } from '@/types/views';

const inputClass =
    'px-3 rounded border border-slate-300 bg-white text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]';
const cardClass = 'bg-white rounded-lg border border-slate-200 text-xs';
const BIN_LIST_ID = 'putaway-bins';
const ALL = 'ALL';

const storageKey = (item: PutawayItem) => item.storageCode ?? item.storage ?? 'NONE';

function ProductCell({ item }: { item: PutawayItem }) {
    return (
        <td className="py-2.5 px-3 min-w-44">
            <div className="font-medium">{item.productName}</div>
            <div className="font-mono text-[10px] text-slate-600">{item.sku}</div>
        </td>
    );
}

function NotesCell({ item }: { item: PutawayItem }) {
    return (
        <td className="py-2.5 px-3 max-w-56 break-words">
            {item.notes || (item.scNotes ? null : '-')}
            <ScNote note={item.scNotes} />
        </td>
    );
}

/** Mengganti bin satu baris: scan atau ketik kode rak lalu Enter. */
function BinEditor({ label, onSubmit, onCancel }: { label: string; onSubmit: (code: string) => void; onCancel: () => void }) {
    const ref = useRef<HTMLInputElement>(null);
    useEffect(() => ref.current?.focus(), []);
    return (
        <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
                e.preventDefault();
                const code = ref.current?.value.trim();
                if (code) onSubmit(code);
            }}
        >
            <input
                ref={ref}
                list={BIN_LIST_ID}
                autoComplete="off"
                aria-label={label}
                placeholder="Scan rak"
                onKeyDown={(e) => e.key === 'Escape' && onCancel()}
                className={clsx(inputClass, 'h-8 w-36 font-mono')}
            />
            <Button type="submit" size="sm">OK</Button>
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Batal</Button>
        </form>
    );
}

interface PutawayPanelProps {
    items: PutawayItem[];
    bins: PutawayBin[];
    awbPackages: AwbPackage[];
    userId: string;
}

/** Putaway dengan scan: hasilnya dikumpulkan di daftar, lalu disimpan sekali di akhir (Issue #101). */
export function PutawayPanel({ items: allItems, bins, awbPackages, userId }: PutawayPanelProps) {
    const router = useRouter();
    const canAct = useCanPerform('PUTAWAY');
    const { values: draft, setValues: setDraft, restored, reset } = useFormDraft<PutawayDraft>({
        key: `wrms_putaway_draft_v1:${userId}`,
        base: 'v1',
        initial: () => EMPTY_PUTAWAY,
        parse: parsePutawayDraft,
    });
    const [feedback, setFeedback] = useState<Pick<ScanOutcome, 'tone' | 'text'> | null>(null);
    /** Scan yang gagal tetap tampil sampai ditutup, karena petugas sering tidak melihat layar saat scan beruntun. */
    const [failures, setFailures] = useState<{ code: string; text: string }[]>([]);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [savedOnce, setSavedOnce] = useState(false);
    /** Barang yang baru disimpan disembunyikan sambil menunggu data server diperbarui. */
    const [stored, setStored] = useState<{ from: PutawayItem[]; ids: Set<string> } | null>(null);
    const scanRef = useRef<HTMLInputElement>(null);

    const items = stored?.from === allItems ? allItems.filter((i) => !stored.ids.has(i.id)) : allItems;
    const itemById = new Map(items.map((i) => [i.id, i]));
    const binById = new Map(bins.map((b) => [b.id, b]));

    // Barang yang sudah tidak antre dan bin yang sudah dihapus tidak ikut dikerjakan.
    const gone = draft.rows.filter((r) => !itemById.has(r.itemId));
    const live: PutawayDraft = {
        rows: draft.rows
            .filter((r) => itemById.has(r.itemId))
            .map((r) => (r.binId && !binById.has(r.binId) ? { ...r, binId: null } : r)),
        activeBinId: draft.activeBinId && binById.has(draft.activeBinId) ? draft.activeBinId : null,
    };
    const update = (next: PutawayDraft) => setDraft({ ...next, rows: [...gone, ...next.rows] });

    const listed = new Set(live.rows.map((r) => r.itemId));
    const ready = live.rows.filter((r) => r.binId);
    const waiting = live.rows.length - ready.length;
    const activeBin = live.activeBinId ? binById.get(live.activeBinId) : undefined;

    const groups = new Map<string, { label: string; left: number }>();
    for (const item of items) {
        const key = storageKey(item);
        const group = groups.get(key) ?? { label: item.storage ?? 'Tanpa storage', left: 0 };
        groups.set(key, { ...group, left: group.left + (listed.has(item.id) ? 0 : 1) });
    }
    const [tabInUrl, setTab] = useUrlTab<string>('storage', [ALL, ...groups.keys()], ALL);
    const tab = groups.has(tabInUrl) ? tabInUrl : ALL;
    const query = search.trim().toLowerCase();
    const visible = items.filter(
        (i) =>
            (tab === ALL || storageKey(i) === tab) &&
            [i.rmaNumber, i.sku, i.productName, ...i.awbs].some((v) => v.toLowerCase().includes(query))
    );

    const focusScan = () => scanRef.current?.focus();

    // Fokus sering pindah ke tombol atau centang. Scan berikutnya tetap diarahkan ke kolom scan.
    useEffect(() => {
        const redirect = (e: KeyboardEvent) => {
            if (e.key.length !== 1 || e.key === ' ' || e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.target instanceof HTMLElement && e.target.matches('input:not([type=checkbox]), textarea, select')) return;
            scanRef.current?.focus();
        };
        document.addEventListener('keydown', redirect);
        return () => document.removeEventListener('keydown', redirect);
    }, []);

    const fail = (code: string, text: string) =>
        setFailures((prev) => [{ code, text }, ...prev.filter((f) => f.code !== code)]);

    const show = (outcome: ScanOutcome, code?: string) => {
        update(outcome.draft);
        if (outcome.tone === 'error' && code) {
            setFeedback(null);
            fail(code, outcome.text);
            return;
        }
        setFeedback({ tone: outcome.tone, text: outcome.text });
        if (code) setFailures((prev) => prev.filter((f) => f.code !== code));
    };

    const explain = async (code: string) => {
        fail(code, `${code} tidak ada di antrean putaway. Memeriksa alasannya...`);
        // Hanya mengganti pesan yang masih tampil: petugas bisa sudah menutupnya atau berhasil men-scan ulang.
        const replace = (text: string) => setFailures((prev) => prev.map((f) => (f.code === code ? { code, text } : f)));
        try {
            const res = await fetch(`/api/disposition/lookup?code=${encodeURIComponent(code)}`);
            const json = await res.json();
            if (!res.ok) throw new Error(json.error);
            replace(json.message);
            if (json.waiting) router.refresh();
        } catch {
            replace(`${code} tidak ada di antrean putaway.`);
        }
    };

    const handleCode = (raw: string) => {
        const code = raw.toUpperCase();
        const outcome = applyScan(live, code, { items, bins, awbPackages });
        if (outcome) {
            show(outcome, code);
        } else {
            setFeedback(null);
            void explain(code);
        }
        focusScan();
    };

    const changeBin = (itemId: string, code: string) => {
        setEditingId(null);
        const bin = findBin(bins, code);
        // Selain rak yang valid diproses seperti scan biasa, jadi RMA yang ter-scan ke sini tidak hilang.
        if (!bin || binProblem(bin)) return handleCode(code);
        const moved = withBoxmates([itemById.get(itemId)!], items);
        const ids = new Set(moved.map((i) => i.id));
        const conflict = moved.map((i) => binConflict(live, i, bin, { items, bins })).find((problem) => problem !== null);
        if (conflict) {
            setFeedback({ tone: 'error', text: conflict });
            return focusScan();
        }
        update({ ...live, rows: live.rows.map((r) => (ids.has(r.itemId) ? { ...r, binId: bin.id } : r)) });
        setFeedback({ tone: 'ok', text: `${[...new Set(moved.map((i) => i.rmaNumber))].join(', ')} pindah ke ${bin.code}.` });
        focusScan();
    };

    const toggle = (item: PutawayItem) => {
        // Isi satu box ditaruh di bin yang sama, jadi dipilih dan dilepas bersama.
        const together = withBoxmates([item], items);
        if (listed.has(item.id)) {
            update({ ...live, rows: live.rows.filter((r) => !together.some((i) => i.id === r.itemId)) });
            setFeedback(null);
        } else {
            show(addItems(live, together, { items, bins }));
        }
        focusScan();
    };

    const submit = async () => {
        setSubmitting(true);
        setFeedback(null);
        const ids = new Set(ready.map((r) => r.itemId));
        try {
            const res = await fetch('/api/disposition', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items: ready.map((r) => ({ returnItemId: r.itemId, destinationBinId: r.binId })) }),
            });
            const json = await res.json();
            if (!res.ok) {
                setFeedback({ tone: 'error', text: `Belum ada yang tersimpan. ${json.error || 'Coba lagi.'}` });
                return;
            }
            setStored({ from: allItems, ids });
            // Memakai nilai terbaru, karena petugas bisa terus men-scan selama menunggu.
            setDraft((prev) => ({ ...prev, rows: prev.rows.filter((r) => !ids.has(r.itemId)) }));
            setSavedOnce(true);
            setFeedback({ tone: 'ok', text: json.message });
        } catch {
            // Balasan server tidak sampai, jadi hasilnya belum pasti. Barang yang ternyata tersimpan keluar dari daftar setelah dimuat ulang.
            setFeedback({ tone: 'error', text: 'Koneksi ke server terputus. Periksa daftar di bawah sebelum menyimpan lagi.' });
        } finally {
            setSubmitting(false);
            router.refresh();
            focusScan();
        }
    };

    return (
        <div className="space-y-4">
            <ActionNotice action="PUTAWAY" />
            {canAct && restored && !savedOnce && live.rows.length > 0 && <DraftNotice onStartOver={reset} disabled={submitting} />}

            {canAct && gone.length > 0 && (
                <div role="status" className="flex items-start justify-between gap-3 px-3 py-2 rounded-md text-xs border bg-amber-50 border-amber-200 text-amber-900">
                    <span>
                        <strong className="font-mono">{[...new Set(gone.map((r) => r.rmaNumber))].join(', ')}</strong> dikeluarkan
                        dari daftar karena sudah tidak menunggu putaway, misalnya sudah disimpan petugas lain.
                    </span>
                    <button type="button" className="font-semibold hover:underline" onClick={() => setDraft(live)}>Tutup</button>
                </div>
            )}

            <section className={clsx(cardClass, canAct ? 'p-4 grid gap-4 md:grid-cols-2' : 'hidden')}>
                <form
                    className="space-y-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        const input = scanRef.current!;
                        const code = input.value.trim();
                        input.value = '';
                        if (code) handleCode(code);
                    }}
                >
                    <label htmlFor="putaway-scan" className="flex items-center gap-2 font-bold text-slate-800">
                        <ScanBarcode className="w-4 h-4 text-[#0A66C2]" />
                        Scan No RMA, AWB, atau rak
                    </label>
                    <input
                        id="putaway-scan"
                        ref={scanRef}
                        autoFocus
                        autoComplete="off"
                        placeholder="Scan, atau ketik lalu Enter"
                        className={clsx(inputClass, 'w-full h-11 font-mono text-sm uppercase placeholder:normal-case')}
                    />
                </form>

                <div
                    aria-live="polite"
                    className={clsx(
                        'rounded-md border px-4 py-3 flex items-center justify-between gap-3',
                        activeBin
                            ? 'bg-blue-50 border-blue-200 text-blue-900'
                            : waiting > 0
                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                    )}
                >
                    <div>
                        <p className="text-lg font-bold">
                            {activeBin ? (
                                <>Bin aktif: <span className="font-mono">{activeBin.code}</span></>
                            ) : waiting > 0 ? (
                                `${waiting} barang menunggu bin`
                            ) : (
                                'Siap scan'
                            )}
                        </p>
                        <p>
                            {activeBin
                                ? `${activeBin.label}. Setiap RMA yang di-scan masuk ke sini.`
                                : waiting > 0
                                  ? 'Scan rak untuk menaruh semuanya, atau lanjut scan RMA.'
                                  : 'Scan RMA dulu lalu raknya, atau scan rak dulu lalu isinya.'}
                        </p>
                    </div>
                    {activeBin && (
                        <Button
                            variant="outline"
                            onClick={() => {
                                update({ ...live, activeBinId: null });
                                setFeedback(null);
                                focusScan();
                            }}
                        >
                            Selesai
                        </Button>
                    )}
                </div>

                {feedback && (
                    <p
                        role={feedback.tone === 'error' ? 'alert' : 'status'}
                        className={clsx(
                            'md:col-span-2 flex items-start gap-2 px-3 py-2 rounded-md border',
                            feedback.tone === 'ok' && 'bg-emerald-50 border-emerald-200 text-emerald-800',
                            feedback.tone === 'warn' && 'bg-amber-50 border-amber-200 text-amber-900',
                            feedback.tone === 'error' && 'bg-rose-50 border-rose-200 text-rose-800'
                        )}
                    >
                        {feedback.tone === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                        {feedback.text}
                    </p>
                )}

                {failures.length > 0 && (
                    <div role="alert" className="md:col-span-2 px-3 py-2 rounded-md border bg-rose-50 border-rose-200 text-rose-800">
                        <div className="flex items-center justify-between gap-3 font-bold">
                            <span>{failures.length} scan ditolak</span>
                            <button type="button" className="font-semibold hover:underline" onClick={() => setFailures([])}>Tutup</button>
                        </div>
                        <ul className="mt-1 space-y-0.5 max-h-28 overflow-auto">
                            {failures.map((f) => <li key={f.code}>{f.text}</li>)}
                        </ul>
                    </div>
                )}
            </section>

            {canAct && live.rows.length > 0 && (
                <section className={cardClass} aria-label="Hasil scan">
                    <h2 className="px-4 py-3 border-b border-slate-200 text-sm font-bold text-slate-900">
                        Hasil Scan <span className="font-normal text-slate-600">· {live.rows.length} barang, belum disimpan</span>
                    </h2>
                    <datalist id={BIN_LIST_ID}>
                        {bins.filter((b) => !binProblem(b)).map((b) => (
                            <option key={b.id} value={b.code}>{b.label}</option>
                        ))}
                    </datalist>
                    <div className="max-h-[45vh] overflow-auto">
                        <table className="w-full text-left">
                            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600">
                                <tr>
                                    {['No RMA', 'Produk', 'Qty', 'Storage QC', 'Catatan', 'Bin', ''].map((h) => (
                                        <th key={h} className="py-2 px-3 font-semibold whitespace-nowrap">{h}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-slate-800">
                                {/* Yang terakhir di-scan di atas. */}
                                {live.rows.toReversed().map((row) => {
                                    const item = itemById.get(row.itemId)!;
                                    const bin = row.binId ? binById.get(row.binId) : undefined;
                                    const name = `${item.rmaNumber} ${item.sku}`;
                                    return (
                                        <tr key={row.itemId} className={clsx('align-top', !bin && 'bg-amber-50/60')}>
                                            <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                                                {item.rmaNumber}
                                                <OriginTag origin={item.origin} />
                                                <BoxTag box={item.box} rmaNumber={item.rmaNumber} />
                                            </td>
                                            <ProductCell item={item} />
                                            <td className="py-2.5 px-3 font-bold">{item.quantity}<PcsNote item={item} /></td>
                                            <td className="py-2.5 px-3 whitespace-nowrap">{item.storage ?? '-'}</td>
                                            <NotesCell item={item} />
                                            <td className="py-2.5 px-3 min-w-52">
                                                {editingId === row.itemId ? (
                                                    <BinEditor
                                                        label={`Bin baru ${name}`}
                                                        onSubmit={(code) => changeBin(row.itemId, code)}
                                                        onCancel={() => {
                                                            setEditingId(null);
                                                            focusScan();
                                                        }}
                                                    />
                                                ) : (
                                                    <div className="flex items-center gap-2">
                                                        <span className={clsx('font-bold whitespace-nowrap', bin ? 'font-mono' : 'text-amber-800')}>
                                                            {bin?.code ?? 'Belum ada bin'}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            aria-label={`Ganti bin ${name}`}
                                                            onClick={() => setEditingId(row.itemId)}
                                                            className="font-semibold text-[#0A66C2] hover:underline"
                                                        >
                                                            {bin ? 'Ganti' : 'Isi'}
                                                        </button>
                                                    </div>
                                                )}
                                                {bin && isOtherStorage(item, bin) && (
                                                    <div className="mt-0.5 text-amber-800">
                                                        Rak {BIN_TYPE_LABELS[bin.binType] ?? bin.binType}, beda dengan storage QC
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-3 text-right">
                                                <button
                                                    type="button"
                                                    aria-label={`Hapus ${name} dari daftar`}
                                                    title="Hapus dari daftar"
                                                    onClick={() => toggle(item)}
                                                    className="text-slate-500 hover:text-rose-700"
                                                >
                                                    <X className="w-4 h-4" />
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    <footer className="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3">
                        {waiting > 0 && <p className="text-amber-800">{waiting} barang belum punya bin, jadi tidak ikut disimpan.</p>}
                        <Button onClick={submit} disabled={ready.length === 0} isLoading={submitting}>Simpan {ready.length} Barang</Button>
                    </footer>
                </section>
            )}

            <section className={cardClass} aria-label="Belum ditaruh">
                <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div role="group" aria-label="Storage dari QC" className="flex flex-wrap gap-1.5">
                        {[[ALL, { label: 'Semua', left: items.length - listed.size }] as const, ...groups].map(([key, group]) => (
                            <button
                                key={key}
                                type="button"
                                aria-pressed={tab === key}
                                onClick={() => setTab(key)}
                                className={clsx(
                                    'px-2.5 py-1.5 rounded border font-semibold',
                                    tab === key
                                        ? 'bg-[#0A66C2] border-[#0A66C2] text-white'
                                        : 'border-slate-300 text-slate-600 hover:text-slate-900'
                                )}
                            >
                                {group.label} ({group.left})
                            </button>
                        ))}
                    </div>
                    <input
                        type="search"
                        aria-label="Cari barang menunggu putaway"
                        placeholder="Cari RMA, AWB, SKU, atau produk"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        onKeyDown={(e) => {
                            // Barcode yang ter-scan ke kolom ini tetap diproses sebagai scan.
                            const code = search.trim();
                            if (e.key !== 'Enter' || !canAct || !code || !applyScan(live, code, { items, bins, awbPackages })) return;
                            setSearch('');
                            handleCode(code);
                        }}
                        className={clsx(inputClass, 'h-9 w-64')}
                    />
                </div>
                <div className="max-h-[55vh] overflow-auto">
                    <table className="w-full text-left">
                        <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600">
                            <tr>
                                <th className="py-2 px-3 w-8"><span className="sr-only">Pilih</span></th>
                                {['No RMA', 'Produk', 'Qty', 'Storage QC', 'Catatan'].map((h) => (
                                    <th key={h} className="py-2 px-3 font-semibold whitespace-nowrap">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-800">
                            {visible.map((item) => (
                                <tr key={item.id} className={clsx('align-top', listed.has(item.id) && 'bg-blue-50/60')}>
                                    <td className="py-2.5 px-3">
                                        <input
                                            type="checkbox"
                                            className="w-4 h-4"
                                            aria-label={`Pilih ${item.rmaNumber} ${item.sku}`}
                                            disabled={!canAct || !item.graded}
                                            checked={listed.has(item.id)}
                                            onChange={() => toggle(item)}
                                        />
                                    </td>
                                    <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                                        {item.rmaNumber}
                                        <OriginTag origin={item.origin} />
                                        <BoxTag box={item.box} rmaNumber={item.rmaNumber} />
                                        {!item.graded && <div className="font-sans font-medium text-amber-800">Belum dinilai QC</div>}
                                    </td>
                                    <ProductCell item={item} />
                                    <td className="py-2.5 px-3 font-bold">{item.quantity}<PcsNote item={item} /></td>
                                    <td className="py-2.5 px-3 whitespace-nowrap">{item.storage ?? '-'}</td>
                                    <NotesCell item={item} />
                                </tr>
                            ))}
                            {visible.length === 0 && (
                                <tr>
                                    <td colSpan={6} className="py-10 text-center text-slate-600">
                                        {items.length === 0
                                            ? 'Tidak ada barang yang menunggu putaway.'
                                            : 'Tidak ada barang yang cocok dengan pencarian.'}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </section>
        </div>
    );
}
