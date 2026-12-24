'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { Button } from '@/components/ui/button';
import {
    STORAGE_DISPOSITIONS,
    STORAGE_DISPOSITION_LABELS,
    suggestBins,
    type BinSpace,
    type StorageDisposition,
} from '@/lib/putaway';
import type { PutawayItem } from '@/types/views';

export interface PutawayBin extends BinSpace {
    code: string;
    label: string;
}

const selectClass =
    'h-9 px-2 rounded border border-slate-300 bg-white text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]';

function BinSelect({
    bins,
    preferredType,
    value,
    label,
    onChange,
}: {
    bins: PutawayBin[];
    preferredType: string | null;
    value: string;
    label: string;
    onChange: (binId: string) => void;
}) {
    const option = (b: PutawayBin) => (
        <option key={b.id} value={b.id}>
            {b.code} — {b.label} ({b.currentOccupancy}/{b.capacity})
        </option>
    );
    const preferred = bins.filter((b) => b.binType === preferredType);
    return (
        <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={clsx(selectClass, 'w-full')}>
            <option value="">Pilih bin...</option>
            {preferred.length > 0 && <optgroup label="Sesuai storage">{preferred.map(option)}</optgroup>}
            <optgroup label="Bin lain">{bins.filter((b) => b.binType !== preferredType).map(option)}</optgroup>
        </select>
    );
}

function StorageGroup({
    title,
    items,
    bins,
    onStored,
}: {
    title: string;
    items: PutawayItem[];
    bins: PutawayBin[];
    onStored: (message: string) => void;
}) {
    const suggested = useMemo(() => suggestBins(items.filter((i) => i.graded), bins), [items, bins]);
    const [binOverrides, setBinOverrides] = useState<Record<string, string>>({});
    const [dispositions, setDispositions] = useState<Record<string, StorageDisposition>>({});
    const [skipped, setSkipped] = useState<Set<string>>(new Set());
    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const binOf = (id: string) => binOverrides[id] ?? suggested[id] ?? '';
    const chosen = items.filter((i) => i.graded && !skipped.has(i.id));
    const ready = chosen.length > 0 && chosen.every((i) => binOf(i.id) && (i.disposition ?? dispositions[i.id]));

    const submit = async () => {
        setSubmitting(true);
        setError('');
        try {
            const res = await fetch('/api/disposition', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    items: chosen.map((i) => ({
                        returnItemId: i.id,
                        destinationBinId: binOf(i.id),
                        ...(i.disposition ? {} : { actionType: dispositions[i.id] }),
                    })),
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal menyimpan barang ke bin.');
            onStored(json.message);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <section className="bg-white rounded-lg border border-slate-200 overflow-hidden text-xs">
            <header className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-slate-900">
                    {title} <span className="font-normal text-slate-600">· {items.length} barang</span>
                </h2>
                <div className="w-72 max-w-full">
                    <BinSelect
                        label={`Bin untuk semua barang ${title}`}
                        bins={bins}
                        preferredType={items[0].binType}
                        value={
                            chosen.length > 0 && chosen.every((i) => binOf(i.id) === binOf(chosen[0].id)) ? binOf(chosen[0].id) : ''
                        }
                        onChange={(binId) => setBinOverrides(Object.fromEntries(items.map((i) => [i.id, binId])))}
                    />
                </div>
            </header>
            <div className="overflow-x-auto">
                <table className="w-full text-left">
                    <thead className="text-slate-600">
                        <tr>
                            {['Simpan', 'No RMA', 'Produk', 'Qty', 'Notes', 'Disposisi', 'Bin'].map((h) => (
                                <th key={h} className="py-2 px-3 font-semibold">{h}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-800">
                        {items.map((item) => (
                            <tr key={item.id} className="align-top">
                                <td className="py-2.5 px-3">
                                    <input
                                        type="checkbox"
                                        className="w-4 h-4"
                                        aria-label={`Simpan ${item.rmaNumber} ${item.sku}`}
                                        disabled={!item.graded}
                                        checked={item.graded && !skipped.has(item.id)}
                                        onChange={() =>
                                            setSkipped((prev) => {
                                                const next = new Set(prev);
                                                if (!next.delete(item.id)) next.add(item.id);
                                                return next;
                                            })
                                        }
                                    />
                                </td>
                                <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">{item.rmaNumber}</td>
                                <td className="py-2.5 px-3">
                                    <div className="font-medium">{item.productName}</div>
                                    <div className="font-mono text-[10px] text-slate-500">{item.sku}</div>
                                </td>
                                <td className="py-2.5 px-3 font-bold">{item.quantity}</td>
                                <td className="py-2.5 px-3 max-w-56 break-words">{item.notes || '-'}</td>
                                <td className="py-2.5 px-3">
                                    {!item.graded ? (
                                        <span className="font-medium text-amber-800">Belum dinilai QC</span>
                                    ) : item.disposition ? (
                                        <>
                                            <div className="font-semibold">{STORAGE_DISPOSITION_LABELS[item.disposition]}</div>
                                            <div className="text-[10px] text-slate-500">QC: {item.qcAction}</div>
                                        </>
                                    ) : (
                                        <select
                                            aria-label={`Disposisi ${item.rmaNumber} ${item.sku}`}
                                            value={dispositions[item.id] ?? ''}
                                            onChange={(e) =>
                                                setDispositions((prev) => ({ ...prev, [item.id]: e.target.value as StorageDisposition }))
                                            }
                                            className={selectClass}
                                        >
                                            <option value="" disabled>Pilih disposisi...</option>
                                            {STORAGE_DISPOSITIONS.map((d) => (
                                                <option key={d} value={d}>{STORAGE_DISPOSITION_LABELS[d]}</option>
                                            ))}
                                        </select>
                                    )}
                                </td>
                                <td className="py-2.5 px-3 min-w-56">
                                    {item.graded && (
                                        <BinSelect
                                            label={`Bin ${item.rmaNumber} ${item.sku}`}
                                            bins={bins}
                                            preferredType={item.binType}
                                            value={binOf(item.id)}
                                            onChange={(binId) => setBinOverrides((prev) => ({ ...prev, [item.id]: binId }))}
                                        />
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <footer className="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3">
                {error && <p role="alert" className="font-medium text-rose-700">{error}</p>}
                {!error && chosen.length > 0 && !ready && (
                    <p className="text-amber-800">Lengkapi bin dan disposisi barang yang dipilih.</p>
                )}
                <Button onClick={submit} disabled={!ready} isLoading={submitting}>Simpan {chosen.length} Barang</Button>
            </footer>
        </section>
    );
}

/** Barang yang sudah diterima SC, dikelompokkan per storage hasil QC. */
export function PutawayPanel({ items, bins }: { items: PutawayItem[]; bins: PutawayBin[] }) {
    const router = useRouter();
    const [scan, setScan] = useState('');
    const [message, setMessage] = useState('');

    const query = scan.trim().toUpperCase();
    const visible = query
        ? items.filter((i) => [i.rmaNumber, i.sku, ...i.awbs].some((c) => c.toUpperCase().includes(query)))
        : items;
    const groups = new Map<string, PutawayItem[]>();
    for (const item of visible) {
        const key = item.storageCode ?? item.storage ?? '';
        groups.set(key, [...(groups.get(key) ?? []), item]);
    }

    return (
        <div className="space-y-4">
            <input
                type="search"
                aria-label="Cari barang menunggu putaway"
                value={scan}
                onChange={(e) => setScan(e.target.value)}
                placeholder="Scan atau cari No RMA / AWB / SKU"
                className={clsx(selectClass, 'w-full h-10 px-3 font-mono text-sm')}
            />
            {message && (
                <p role="status" className="px-3 py-2 rounded-md text-xs border bg-emerald-50 border-emerald-200 text-emerald-800">
                    {message}
                </p>
            )}
            {visible.length === 0 && (
                <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-xs text-slate-500">
                    {items.length === 0 ? 'Tidak ada barang yang menunggu putaway.' : 'Tidak ada barang yang cocok dengan pencarian.'}
                </div>
            )}
            {[...groups].map(([key, list]) => (
                <StorageGroup
                    key={key}
                    title={list[0].storage ?? 'Tanpa storage'}
                    items={list}
                    bins={bins}
                    onStored={(text) => {
                        setMessage(text);
                        setScan('');
                        router.refresh();
                    }}
                />
            ))}
        </div>
    );
}
