'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { clsx } from 'clsx';
import { AlertTriangle, CheckCircle2, ScanBarcode } from 'lucide-react';
import { matchScan } from '@/lib/sc-handover';
import { MAX_WEIGHT_KG } from '@/constants/koli';
import { useCanPerform } from '@/components/ui/action-gate';
import { Button } from '@/components/ui/button';
import { PicSelect } from '@/components/ui/pic-select';
import { ScBoxEditor } from '@/components/ui/sc-box-editor';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';
import { PrintLink } from '@/components/surat-jalan/print-link';
import { deniedMessage } from '@/lib/permissions';
import type { PicOption } from '@/lib/pic';
import { formatKg } from '@/lib/surat-jalan';
import { ScanChoices } from '@/components/ui/scan-choices';
import { ReQcTag } from '@/components/warehouse-handover/re-qc-tag';
import { ScNote } from '@/components/warehouse-handover/sc-note';
import {
    MAX_NOTE_LENGTH,
    MISMATCH_REASON_LABELS,
    MISMATCH_REASONS,
    OWN_MANIFEST_MESSAGE,
    isStaleMatch,
    type ChecklistEntry,
    type MismatchReason,
} from '@/lib/sc-checklist';
import type { ScChecklistManifest } from '@/types/views';

type Entry = ScChecklistManifest['entries'][number];
type Marks = Record<string, ChecklistEntry>;
/** Catatan SC per barang. */
type Notes = Record<string, string>;
interface Message {
    type: 'success' | 'error';
    text: string;
}

/** Nama baris, dibedakan dari barang lain dengan RMA yang sama. */
const nameOf = (entry: Entry) => [entry.rmaNumber, entry.origin].filter(Boolean).join(' ');

const inputClass =
    'h-9 px-3 rounded border border-slate-300 bg-white text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]';
const draftKey = (manifestId: string) => `wrms_sc_checklist_${manifestId}`;

const noSubscription = () => () => {};

function readDraft(manifest: ScChecklistManifest): { marks: Marks; unlisted: string[]; notes: Notes } {
    try {
        const draft = JSON.parse(window.localStorage.getItem(draftKey(manifest.id)) ?? 'null');
        const known = new Map(manifest.entries.map((e) => [e.returnItemId, e]));
        return {
            // Yang datanya berubah setelah dicentang harus dicek lagi.
            marks: Object.fromEntries(
                Object.entries((draft?.marks ?? {}) as Marks).filter(([id, mark]) => {
                    const entry = known.get(id);
                    return entry && !isStaleMatch(mark, entry);
                })
            ),
            unlisted: Array.isArray(draft?.unlisted) ? draft.unlisted : [],
            notes: Object.fromEntries(Object.entries((draft?.notes ?? {}) as Notes).filter(([id]) => known.has(id))),
        };
    } catch {
        return { marks: {}, unlisted: [], notes: {} };
    }
}

function MessageBox({ message, children }: { message: Message; children?: React.ReactNode }) {
    const ok = message.type === 'success';
    const Icon = ok ? CheckCircle2 : AlertTriangle;
    return (
        <div
            role={ok ? 'status' : 'alert'}
            className={clsx(
                'flex items-start gap-2 px-3 py-2 rounded-md text-xs border',
                ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'
            )}
        >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{message.text}</span>
            {children}
        </div>
    );
}

function QtyForm({ entry, onSubmit, onCancel }: { entry: Entry; onSubmit: (qty: number) => void; onCancel: () => void }) {
    const [qty, setQty] = useState('');
    return (
        <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
                e.preventDefault();
                onSubmit(Number(qty));
            }}
        >
            <label className="font-semibold text-slate-700" htmlFor={`qty-${entry.returnItemId}`}>
                Hitung qty fisik {nameOf(entry)}:
            </label>
            <input
                id={`qty-${entry.returnItemId}`}
                autoFocus
                required
                type="number"
                min={0}
                step={1}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className={clsx(inputClass, 'w-24')}
            />
            <Button type="submit" size="sm">Simpan</Button>
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Batal</Button>
        </form>
    );
}

function NoteForm({
    entry,
    initialNote,
    onSubmit,
    onCancel,
}: {
    entry: Entry;
    initialNote: string;
    /** Catatan kosong berarti dihapus. */
    onSubmit: (note: string) => void;
    onCancel: () => void;
}) {
    const [note, setNote] = useState(initialNote);
    return (
        <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
                e.preventDefault();
                onSubmit(note.trim());
            }}
        >
            <label className="font-semibold text-slate-700" htmlFor={`note-${entry.returnItemId}`}>
                Catatan SC {nameOf(entry)}:
            </label>
            <input
                id={`note-${entry.returnItemId}`}
                autoFocus
                autoComplete="off"
                maxLength={MAX_NOTE_LENGTH}
                placeholder="Misalnya dus penyok"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={clsx(inputClass, 'flex-1 min-w-48')}
            />
            <Button type="submit" size="sm" disabled={!note.trim() && !initialNote}>Simpan</Button>
            {initialNote && (
                <Button type="button" size="sm" variant="outline" onClick={() => onSubmit('')}>Hapus</Button>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Batal</Button>
        </form>
    );
}

function MismatchForm({
    entry,
    initialQty,
    onSubmit,
    onCancel,
}: {
    entry: Entry;
    initialQty?: number;
    onSubmit: (mark: ChecklistEntry) => void;
    onCancel: () => void;
}) {
    const [reasons, setReasons] = useState<MismatchReason[]>(initialQty === undefined ? [] : ['QTY']);
    const [qty, setQty] = useState(initialQty === undefined ? '' : String(initialQty));
    const [pcs, setPcs] = useState('');
    const [weight, setWeight] = useState('');
    const [note, setNote] = useState('');
    /** Tidak ada datanya, jadi tidak bisa dibandingkan. */
    const unavailable = [entry.physicalPcs === null && 'PCS', entry.weightKg === null && 'WEIGHT'];
    const toggle = (reason: MismatchReason) =>
        setReasons((prev) => (prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason]));

    return (
        <form
            className="space-y-2"
            onSubmit={(e) => {
                e.preventDefault();
                onSubmit({
                    result: 'MISMATCH',
                    returnItemId: entry.returnItemId,
                    reasons,
                    ...(reasons.includes('QTY') ? { countedQty: Number(qty) } : {}),
                    ...(reasons.includes('PCS') ? { countedPcs: Number(pcs) } : {}),
                    ...(reasons.includes('WEIGHT') ? { reweighedKg: Number(weight) } : {}),
                    note: note.trim(),
                });
            }}
        >
            <fieldset className="flex flex-wrap items-center gap-4">
                <legend className="sr-only">Jenis selisih {nameOf(entry)}</legend>
                {MISMATCH_REASONS.filter((reason) => !unavailable.includes(reason)).map((reason) => (
                    <label key={reason} className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                        <input type="checkbox" checked={reasons.includes(reason)} onChange={() => toggle(reason)} />
                        {MISMATCH_REASON_LABELS[reason]}
                    </label>
                ))}
            </fieldset>
            <div className="flex flex-wrap items-center gap-2">
                {reasons.includes('QTY') && (
                    <input
                        required
                        type="number"
                        min={0}
                        step={1}
                        aria-label="Qty fisik"
                        placeholder="Qty fisik"
                        value={qty}
                        onChange={(e) => setQty(e.target.value)}
                        className={clsx(inputClass, 'w-28')}
                    />
                )}
                {reasons.includes('PCS') && (
                    <input
                        required
                        type="number"
                        min={0}
                        step={1}
                        aria-label="Isi fisik (pcs)"
                        placeholder={`Isi pcs (data ${entry.physicalPcs})`}
                        value={pcs}
                        onChange={(e) => setPcs(e.target.value)}
                        className={clsx(inputClass, 'w-40')}
                    />
                )}
                {reasons.includes('WEIGHT') && (
                    <input
                        required
                        type="number"
                        min={0.001}
                        max={MAX_WEIGHT_KG}
                        step={0.001}
                        aria-label="Timbang ulang (kg)"
                        placeholder="Timbang ulang (kg)"
                        value={weight}
                        onChange={(e) => setWeight(e.target.value)}
                        className={clsx(inputClass, 'w-40')}
                    />
                )}
                <input
                    required
                    maxLength={500}
                    aria-label="Catatan selisih"
                    placeholder="Catatan selisih"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className={clsx(inputClass, 'flex-1 min-w-48')}
                />
                <Button type="submit" size="sm" variant="danger" disabled={reasons.length === 0 || !note.trim()}>
                    Simpan Selisih
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Batal</Button>
            </div>
        </form>
    );
}

function Checklist({
    manifest,
    pics,
    currentUserId,
    lockedReason,
    onFinished,
}: {
    manifest: ScChecklistManifest;
    pics: PicOption[];
    currentUserId: string | null;
    /** Alasan user ini hanya boleh melihat. */
    lockedReason: string | null;
    onFinished: (message: string) => void;
}) {
    const readOnly = lockedReason !== null;
    // Hanya dirender di browser (lihat `inBrowser`), jadi localStorage aman dibaca saat inisialisasi.
    const [draft] = useState(() => readDraft(manifest));
    const [marks, setMarks] = useState<Marks>(draft.marks);
    const [unlisted, setUnlisted] = useState<string[]>(draft.unlisted);
    const [notes, setNotes] = useState<Notes>(draft.notes);
    const [open, setOpen] = useState<{ returnItemId: string; form: 'QTY' | 'MISMATCH' | 'NOTE'; qty?: number } | null>(null);
    const [scan, setScan] = useState('');
    const [message, setMessage] = useState<Message | null>(null);
    /** Barang-barang yang cocok dengan kode terakhir, menunggu petugas memilih. */
    const [choices, setChoices] = useState<Entry[]>([]);
    const [confirming, setConfirming] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [picId, setPicId] = useState(currentUserId ?? '');
    const scanRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        try {
            window.localStorage.setItem(draftKey(manifest.id), JSON.stringify({ marks, unlisted, notes }));
        } catch {
            // Penyimpanan penuh atau diblokir: checklist tetap jalan tanpa draft.
        }
    }, [manifest.id, marks, unlisted, notes]);

    const matched = manifest.entries.filter((e) => marks[e.returnItemId]?.result === 'MATCH').length;
    const mismatched = manifest.entries.filter((e) => marks[e.returnItemId]?.result === 'MISMATCH').length;
    const unchecked = manifest.entries.length - matched - mismatched;

    const closeForm = () => {
        setOpen(null);
        scanRef.current?.focus();
    };
    const mark = (value: ChecklistEntry) => {
        setMarks((prev) => ({ ...prev, [value.returnItemId]: value }));
        setConfirming(false);
        closeForm();
    };
    const unmark = (returnItemId: string) => {
        setMarks((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== returnItemId)));
        setConfirming(false);
    };
    const saveNote = (returnItemId: string, note: string) => {
        setNotes((prev) => {
            const rest = Object.fromEntries(Object.entries(prev).filter(([id]) => id !== returnItemId));
            return note ? { ...rest, [returnItemId]: note } : rest;
        });
        closeForm();
    };
    const markMatch = (entry: Entry) =>
        mark({ result: 'MATCH', returnItemId: entry.returnItemId, countedQty: entry.quantity, countedPcs: entry.physicalPcs });
    const check = (entry: Entry) => {
        if (entry.quantity > 1) setOpen({ returnItemId: entry.returnItemId, form: 'QTY' });
        else markMatch(entry);
    };

    const handleScan = (e: React.FormEvent) => {
        e.preventDefault();
        const code = scan.trim().toUpperCase();
        if (!code) return;
        setScan('');
        setConfirming(false);
        const result = matchScan(manifest.entries, code);
        const left = 'choices' in result ? result.choices.filter((c) => !marks[c.returnItemId]) : [];
        setChoices(left);
        if ('choices' in result) {
            setMessage(left.length > 0 ? null : { type: 'error', text: `Semua barang ${result.choices[0].rmaNumber} sudah dicek.` });
        } else if ('problem' in result) {
            if (result.problem === 'SHARED_AWB') {
                setMessage({ type: 'error', text: result.message });
                return;
            }
            setUnlisted((prev) => (prev.includes(code) ? prev : [...prev, code]));
            setMessage({ type: 'error', text: `${code} tidak ada di manifest ini. Kembalikan ke QC untuk manifest baru.` });
        } else if (marks[result.entry.returnItemId]) {
            setMessage({ type: 'error', text: `${result.entry.rmaNumber} sudah dicek.` });
        } else {
            setMessage(null);
            check(result.entry);
        }
    };

    const submit = async () => {
        setSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/warehouse-handover/checklist', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    manifestId: manifest.id,
                    entries: Object.values(marks),
                    unlistedCodes: unlisted,
                    scNotes: Object.entries(notes).map(([returnItemId, note]) => ({ returnItemId, note })),
                    picId: picId || undefined,
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal menyelesaikan checklist.');
            try {
                window.localStorage.removeItem(draftKey(manifest.id));
            } catch {
                // Draft yang tersisa tidak berpengaruh: manifestnya sudah selesai.
            }
            onFinished(json.message);
        } catch (error) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
            setConfirming(false);
            setSubmitting(false);
        }
    };

    return (
        <div className="space-y-4">
            {readOnly ? (
                <p role="note" className="px-3 py-2 rounded-md text-xs border bg-amber-50 border-amber-200 text-amber-900">
                    {lockedReason}
                </p>
            ) : (
                <form onSubmit={handleScan} className="bg-white rounded-lg border border-slate-200 p-4 space-y-2">
                    <label htmlFor="sc-scan" className="flex items-center gap-2 text-xs font-bold text-slate-800">
                        <ScanBarcode className="w-4 h-4 text-[#0A66C2]" />
                        Scan No RMA / AWB di barang
                    </label>
                    <input
                        id="sc-scan"
                        ref={scanRef}
                        autoFocus
                        autoComplete="off"
                        value={scan}
                        onChange={(e) => setScan(e.target.value)}
                        placeholder="Scan lalu Enter"
                        className={clsx(inputClass, 'w-full h-10 font-mono text-sm')}
                    />
                    {message && <MessageBox message={message} />}
                    {choices.length > 0 && (
                        <ScanChoices
                            text={`${choices[0].rmaNumber} punya beberapa barang di manifest ini. Pilih yang Anda pegang.`}
                            choices={choices.map((c) => ({
                                id: c.returnItemId,
                                label: [c.origin ?? (c.isReQc ? 'QC Ulang' : 'Main'), c.items[0].storage].filter(Boolean).join(' · '),
                            }))}
                            onPick={(id) => {
                                const entry = choices.find((c) => c.returnItemId === id)!;
                                setChoices([]);
                                check(entry);
                            }}
                            onCancel={() => {
                                setChoices([]);
                                scanRef.current?.focus();
                            }}
                        />
                    )}
                </form>
            )}

            <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600">
                        <strong className="font-mono text-[#0A66C2]">{manifest.manifestNumber}</strong> · QC:{' '}
                        {manifest.handedOverBy.name} → SC: {manifest.receivedByScName}
                    </span>
                    <strong className="text-slate-900">
                        {readOnly
                            ? `${manifest.entries.length} barang menunggu dicek`
                            : `${matched + mismatched}/${manifest.entries.length} barang dicek`}
                    </strong>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50/60 text-slate-600">
                            <tr>
                                {['Cocok', 'No RMA', 'Produk', 'Qty', 'Berat', 'Storage', 'Box', 'Notes', ''].map((h) => (
                                    <th key={h} className="py-2.5 px-3 font-semibold">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        {manifest.entries.map((entry) => {
                            const value = marks[entry.returnItemId];
                            const isOpen = open?.returnItemId === entry.returnItemId;
                            return (
                                <tbody
                                    key={entry.returnItemId}
                                    className={clsx(
                                        'border-t border-slate-200 text-slate-800',
                                        value?.result === 'MATCH' && 'bg-emerald-50/70',
                                        value?.result === 'MISMATCH' && 'bg-rose-50/70'
                                    )}
                                >
                                    {entry.items.map((item, index) => (
                                        <tr key={item.id} className="align-top">
                                            {index === 0 && (
                                                <>
                                                    <td rowSpan={entry.items.length} className="py-2.5 px-3">
                                                        <input
                                                            type="checkbox"
                                                            className="w-4 h-4"
                                                            aria-label={`${nameOf(entry)} cocok`}
                                                            checked={value?.result === 'MATCH'}
                                                            disabled={readOnly}
                                                            onChange={() =>
                                                                value?.result === 'MATCH' ? unmark(entry.returnItemId) : check(entry)
                                                            }
                                                        />
                                                    </td>
                                                    <td rowSpan={entry.items.length} className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                                                        {entry.rmaNumber}
                                                        {entry.isReQc && <ReQcTag />}
                                                        <OriginTag origin={entry.origin} />
                                                    </td>
                                                </>
                                            )}
                                            <td className="py-2.5 px-3">
                                                <div className="font-medium">{item.productName}</div>
                                                <div className="font-mono text-[10px] text-slate-500">{item.sku}</div>
                                            </td>
                                            <td className="py-2.5 px-3 font-bold text-sm">{item.quantity}<PcsNote item={item} /></td>
                                            {index === 0 && (
                                                <td rowSpan={entry.items.length} className="py-2.5 px-3 whitespace-nowrap">
                                                    {formatKg(entry.weightKg)}
                                                </td>
                                            )}
                                            <td className="py-2.5 px-3 font-semibold whitespace-nowrap">{item.storage ?? '-'}</td>
                                            {index === 0 && (
                                                <td rowSpan={entry.items.length} className="py-2.5 px-3">
                                                    <ScBoxEditor
                                                        itemId={item.id}
                                                        rmaNumber={entry.rmaNumber}
                                                        box={entry.box}
                                                        disabled={readOnly || submitting}
                                                        options={manifest.entries
                                                            .filter((e) => e.rmaNumber !== entry.rmaNumber)
                                                            .map((e) => ({ id: e.items[0].id, rmaNumber: e.rmaNumber, origin: e.origin }))}
                                                    />
                                                </td>
                                            )}
                                            <td className="py-2.5 px-3 max-w-56 break-words">
                                                {item.notes || (index === 0 && notes[entry.returnItemId] ? null : '-')}
                                                {index === 0 && <ScNote note={notes[entry.returnItemId]} />}
                                            </td>
                                            {index === 0 && (
                                                <td rowSpan={entry.items.length} className="py-2.5 px-3 text-right whitespace-nowrap">
                                                    {!readOnly && (
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            className="mr-2"
                                                            onClick={() => setOpen({ returnItemId: entry.returnItemId, form: 'NOTE' })}
                                                        >
                                                            {notes[entry.returnItemId] ? 'Edit Notes' : 'Add Notes'}
                                                        </Button>
                                                    )}
                                                    {readOnly ? null : value?.result === 'MISMATCH' ? (
                                                        <Button size="sm" variant="ghost" onClick={() => unmark(entry.returnItemId)}>
                                                            Batalkan selisih
                                                        </Button>
                                                    ) : (
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            onClick={() => setOpen({ returnItemId: entry.returnItemId, form: 'MISMATCH' })}
                                                        >
                                                            Selisih
                                                        </Button>
                                                    )}
                                                </td>
                                            )}
                                        </tr>
                                    ))}
                                    {value?.result === 'MISMATCH' && (
                                        <tr>
                                            <td colSpan={9} className="px-3 pb-2.5 text-rose-800">
                                                {value.reasons.map((r) => MISMATCH_REASON_LABELS[r]).join(', ')}: {value.note}
                                            </td>
                                        </tr>
                                    )}
                                    {isOpen && (
                                        <tr>
                                            <td colSpan={9} className="px-3 py-3 bg-slate-50 border-t border-slate-200">
                                                {open.form === 'NOTE' ? (
                                                    <NoteForm
                                                        entry={entry}
                                                        initialNote={notes[entry.returnItemId] ?? ''}
                                                        onSubmit={(note) => saveNote(entry.returnItemId, note)}
                                                        onCancel={closeForm}
                                                    />
                                                ) : open.form === 'QTY' ? (
                                                    <QtyForm
                                                        entry={entry}
                                                        onCancel={closeForm}
                                                        onSubmit={(qty) =>
                                                            qty === entry.quantity
                                                                ? markMatch(entry)
                                                                : setOpen({ returnItemId: entry.returnItemId, form: 'MISMATCH', qty })
                                                        }
                                                    />
                                                ) : (
                                                    <MismatchForm
                                                        entry={entry}
                                                        initialQty={open.qty}
                                                        onSubmit={mark}
                                                        onCancel={closeForm}
                                                    />
                                                )}
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            );
                        })}
                    </table>
                </div>
            </div>

            {unlisted.length > 0 && (
                <div className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
                    <p className="font-semibold">Ada fisik, tetapi tidak ada di manifest ini:</p>
                    <ul className="flex flex-wrap gap-2">
                        {unlisted.map((code) => (
                            <li key={code} className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white border border-amber-200">
                                <span className="font-mono">{code}</span>
                                <button
                                    type="button"
                                    aria-label={`Hapus ${code}`}
                                    className="font-bold hover:text-rose-700"
                                    onClick={() => setUnlisted((prev) => prev.filter((c) => c !== code))}
                                >
                                    ×
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            <div className={clsx('flex flex-wrap items-center justify-end gap-3 text-xs', readOnly && 'hidden')}>
                <PicSelect
                    label="PIC In"
                    options={pics.filter((p) => p.id !== manifest.handedOverBy.id)}
                    value={picId}
                    onChange={setPicId}
                />
                {confirming ? (
                    <>
                        <span className="text-slate-700">
                            <strong>{matched}</strong> diterima, <strong>{mismatched + unchecked}</strong> masuk Selisih
                            {unchecked > 0 && ` (${unchecked} belum dicentang)`}. Lanjut?
                        </span>
                        <Button size="md" variant="ghost" onClick={() => setConfirming(false)} disabled={submitting}>
                            Batal
                        </Button>
                        <Button size="md" onClick={submit} isLoading={submitting}>Ya, Selesaikan</Button>
                    </>
                ) : (
                    <Button size="md" onClick={() => setConfirming(true)} disabled={open !== null}>
                        Selesai Checklist
                    </Button>
                )}
            </div>
        </div>
    );
}

export function ScChecklistTab({
    manifests,
    pics,
    currentUserId,
    onDone,
}: {
    manifests: ScChecklistManifest[];
    /** Pilihan PIC In. */
    pics: PicOption[];
    currentUserId: string | null;
    onDone: () => void;
}) {
    const canAct = useCanPerform('SC_CHECKLIST');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    // Server tidak punya draft, jadi daftar baru dirender setelah hydration supaya isinya tidak berbeda.
    const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
    const [finished, setFinished] = useState<{ id: string; text: string } | null>(null);
    // Manifest yang baru selesai disembunyikan sambil menunggu data server diperbarui.
    const pending = manifests.filter((m) => m.id !== finished?.id);
    const isOwn = (m: ScChecklistManifest) => m.handedOverBy.id === currentUserId;
    // Yang dibuka lebih dulu adalah manifest yang bisa dikerjakan user ini.
    const selected = pending.find((m) => m.id === selectedId) ?? pending.find((m) => !isOwn(m)) ?? pending[0];

    return (
        <div className="space-y-4">
            <p className="text-xs text-slate-600">
                Cocokkan fisik dengan daftar QC di area QC, sebelum barang dibawa ke gudang. Barang yang tidak dicentang masuk
                Selisih.
            </p>
            {finished && (
                <MessageBox message={{ type: 'success', text: finished.text }}>
                    <PrintLink type="qc-sc" id={finished.id} />
                </MessageBox>
            )}
            {pending.length > 1 && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    Manifest
                    <select value={selected.id} onChange={(e) => setSelectedId(e.target.value)} className={inputClass}>
                        {pending.map((m) => (
                            <option key={m.id} value={m.id}>
                                {m.manifestNumber} ({m.entries.length} barang)
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {selected && !inBrowser ? null : selected ? (
                <Checklist
                    key={selected.id}
                    manifest={selected}
                    pics={pics}
                    currentUserId={currentUserId}
                    lockedReason={!canAct ? deniedMessage('SC_CHECKLIST') : isOwn(selected) ? OWN_MANIFEST_MESSAGE : null}
                    onFinished={(text) => {
                        setFinished({ id: selected.id, text });
                        onDone();
                    }}
                />
            ) : (
                <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-xs text-slate-500">
                    Tidak ada manifest yang menunggu checklist.
                </div>
            )}
        </div>
    );
}
