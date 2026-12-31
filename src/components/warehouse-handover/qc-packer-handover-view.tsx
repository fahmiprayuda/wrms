'use client';

import { ActionNotice, useCanOpenPage, useCanPerform } from '@/components/ui/action-gate';
import { PrintLink } from '@/components/surat-jalan/print-link';
import React, { useMemo, useState } from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import {
    PackageCheck,
    Clock,
    FileText,
    Loader2,
    CheckCircle2,
    AlertCircle,
    Search,
    ArrowRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DispositionBadge } from '@/components/ui/badge';
import { PcsNote } from '@/components/ui/pcs-note';
import type { PackerManifestSummary } from '@/lib/packer-manifest';
import { pickFromStorageNote } from '@/lib/stock-control';
import type { QtyWithPcs } from '@/lib/units';

interface StaffOption {
    id: string;
    name: string;
    email: string;
    role: string;
}

interface PackerItemRow extends QtyWithPcs {
    id: string;
    sku: string;
    productName: string;
    returnOrder: { id: string; rmaNumber: string; trackingNumber: string; tradeType: string };
    packerReceivedAt?: string | Date | null;
    dispositionActions?: Array<{ actionType: string }>;
    /** Periode Stock Control yang belum ditutup. Hanya diisi di Siap Diserahkan. */
    stockControlStays?: Array<{ binCode: string | null }>;
}

export interface QcPackerManifest {
    id: string;
    manifestNumber: string;
    totalItems: number;
    notes: string | null;
    receivedByPackerName: string | null;
    handedOverBy?: { id: string; name: string } | null;
    createdAt: string | Date;
    packerConfirmedAt: string | Date | null;
    returnItems: PackerItemRow[];
    summary: PackerManifestSummary;
}

interface QcPackerHandoverViewProps {
    pendingItems: PackerItemRow[];
    packerStaff: StaffOption[];
    waitingManifests: QcPackerManifest[];
    historyManifests: QcPackerManifest[];
}

type SubTab = 'READY' | 'WAITING' | 'HISTORY';

function formatDateTime(value: string | Date | null | undefined) {
    if (!value) return '—';
    return new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function matchesSearch(item: PackerItemRow, q: string) {
    if (!q.trim()) return true;
    const needle = q.trim().toLowerCase();
    return (
        item.sku.toLowerCase().includes(needle) ||
        item.productName.toLowerCase().includes(needle) ||
        item.returnOrder.rmaNumber.toLowerCase().includes(needle)
    );
}

export function QcPackerHandoverView({
    pendingItems,
    packerStaff,
    waitingManifests,
    historyManifests,
}: QcPackerHandoverViewProps) {
    const router = useRouter();
    const canAct = useCanPerform('HANDOVER_TO_PACKER');
    const canOpenPacker = useCanOpenPage('/packer');
    const [subTab, setSubTab] = useUrlTab<SubTab>('packer', ['READY', 'WAITING', 'HISTORY'], 'READY');

    const [items, setItems] = useState(pendingItems);
    const [waiting, setWaiting] = useState(waitingManifests);
    const [history, setHistory] = useState(historyManifests);

    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [selectedPackerId, setSelectedPackerId] = useState('');
    const [notes, setNotes] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string; manifestId?: string } | null>(null);

    // Sinkronkan state lokal dengan data server setelah router.refresh() (props berubah).
    const [syncedProps, setSyncedProps] = useState({
        items: pendingItems,
        waiting: waitingManifests,
        history: historyManifests,
    });
    if (
        syncedProps.items !== pendingItems ||
        syncedProps.waiting !== waitingManifests ||
        syncedProps.history !== historyManifests
    ) {
        setSyncedProps({ items: pendingItems, waiting: waitingManifests, history: historyManifests });
        setItems(pendingItems);
        setWaiting(waitingManifests);
        setHistory(historyManifests);
        setSelected(new Set());
    }

    const filtered = useMemo(() => items.filter((i) => matchesSearch(i, search)), [items, search]);

    function toggleSelect(id: string) {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    function toggleSelectAll() {
        setSelected((prev) =>
            prev.size === filtered.length ? new Set() : new Set(filtered.map((i) => i.id))
        );
    }

    function switchSubTab(next: SubTab) {
        setSubTab(next);
        setMessage(null);
    }

    async function handleCreateHandover() {
        if (selected.size === 0 || !selectedPackerId) {
            setMessage({ type: 'error', text: 'Pilih minimal 1 barang dan petugas Packer penerima.' });
            return;
        }

        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/packer/handover', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    receivedByPackerId: selectedPackerId,
                    returnItemIds: Array.from(selected),
                    notes: notes.trim() || undefined,
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal menyerahkan ke Packer');

            setItems((prev) => prev.filter((item) => !selected.has(item.id)));
            setSelected(new Set());
            setNotes('');
            setMessage({
                type: 'success',
                manifestId: json.data?.id,
                text: `${json.message} Manifest sekarang menunggu validasi fisik oleh Packer di halaman Packer (tab Manifest Masuk).`,
            });
            router.refresh();
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    const tabs: Array<{ key: SubTab; label: string; count: number; icon: React.ComponentType<{ className?: string }> }> = [
        { key: 'READY', label: 'Siap Diserahkan', count: items.length, icon: PackageCheck },
        { key: 'WAITING', label: 'Menunggu Packer', count: waiting.length, icon: Clock },
        { key: 'HISTORY', label: 'Riwayat', count: history.length, icon: FileText },
    ];

    return (
        <div className="space-y-5">
            <div>
                <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 tracking-tight">QC → Packer Handover</h2>
                    <span className="text-xs px-2 py-0.5 rounded font-mono bg-blue-50 text-[#0A66C2] font-semibold border border-blue-200">
                        Ship-out (Return to MP / Customer)
                    </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                    Barang yang diputuskan ship-out di QC diserahkan ke Packer lewat manifest. Barang baru tampil di halaman
                    Packer setelah manifest dibuat, dan baru masuk Meja Kerja Packing setelah Packer menerima fisiknya
                    (boleh sebagian). Barang yang fisiknya tidak diterima Packer kembali ke tab Siap Diserahkan.
                </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
                {tabs.map((t) => {
                    const Icon = t.icon;
                    const active = subTab === t.key;
                    return (
                        <button
                            key={t.key}
                            type="button"
                            onClick={() => switchSubTab(t.key)}
                            className={clsx(
                                'inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors -mb-px',
                                active
                                    ? 'border-[#0A66C2] text-[#0A66C2]'
                                    : 'border-transparent text-slate-500 hover:text-slate-800'
                            )}
                        >
                            <Icon className="w-3.5 h-3.5" />
                            {t.label}
                            <span
                                className={clsx(
                                    'ml-1 px-1.5 rounded text-[10px] font-mono',
                                    active ? 'bg-blue-100 text-[#0A66C2]' : 'bg-slate-100 text-slate-500'
                                )}
                            >
                                {t.count}
                            </span>
                        </button>
                    );
                })}
            </div>

            {message && (
                <div
                    className={clsx(
                        'flex items-start gap-2 px-3 py-2 rounded-md text-xs border',
                        message.type === 'success'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                    )}
                >
                    {message.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{message.text}</span>
                    {message.manifestId && <PrintLink type="packer" id={message.manifestId} />}
                </div>
            )}

            {subTab === 'READY' && (
                <div className="space-y-3">
                    <ActionNotice action="HANDOVER_TO_PACKER" />
                    <div className="relative max-w-sm">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Cari RMA / SKU / produk..."
                            className="w-full pl-8 pr-3 py-2 rounded-md border border-slate-300 text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                        />
                    </div>

                    <fieldset disabled={!canAct} className="min-w-0 space-y-3">
                        <ItemTable
                            items={filtered}
                            selected={selected}
                            onToggle={toggleSelect}
                            onToggleAll={toggleSelectAll}
                            emptyText="Tidak ada barang ship-out yang menunggu diserahkan ke Packer."
                        />

                        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200">
                            <select
                                value={selectedPackerId}
                                onChange={(e) => setSelectedPackerId(e.target.value)}
                                className="px-3 py-2 rounded-md border border-slate-300 text-xs"
                            >
                                <option value="">Pilih Petugas Packer...</option>
                                {packerStaff.map((s) => (
                                    <option key={s.id} value={s.id}>
                                        {s.name}
                                    </option>
                                ))}
                            </select>
                            <input
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="Catatan (opsional)"
                                className="px-3 py-2 rounded-md border border-slate-300 text-xs w-64"
                            />
                            <Button onClick={handleCreateHandover} disabled={isSubmitting || selected.size === 0} size="sm">
                                {isSubmitting ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                    `Serahkan ke Packer (${selected.size})`
                                )}
                            </Button>
                        </div>
                    </fieldset>
                </div>
            )}

            {subTab === 'WAITING' && (
                <div className="space-y-4">
                    {waiting.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">
                            Tidak ada manifest yang sedang diproses Packer.
                        </p>
                    ) : (
                        waiting.map((m) => (
                            <div key={m.id} className="border border-slate-200 rounded-md overflow-hidden bg-white">
                                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200">
                                    <div className="text-xs">
                                        <span className="font-mono font-bold text-slate-800">{m.manifestNumber}</span>
                                        <span className="text-slate-500">
                                            {' '}· diserahkan {formatDateTime(m.createdAt)} oleh {m.handedOverBy?.name || '—'} · penerima:{' '}
                                            <strong>{m.receivedByPackerName || '—'}</strong>
                                        </span>
                                    </div>
                                    {m.summary.status === 'PARTIAL' ? (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                            Diterima sebagian · {m.summary.receivedCount} diterima · {m.summary.pendingCount} menunggu
                                            {m.summary.returnedCount > 0 ? ` · ${m.summary.returnedCount} dikembalikan ke QC` : ''}
                                        </span>
                                    ) : (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                            Menunggu Packer · {m.summary.pendingCount} item
                                        </span>
                                    )}
                                </div>
                                <ItemTable items={m.returnItems} readOnly />
                                <div className="flex items-center justify-between px-3 py-2 border-t border-slate-100 text-[11px] text-slate-500">
                                    <span>
                                        Penerimaan fisik diproses oleh {m.receivedByPackerName || 'petugas Packer'} di halaman Packer.
                                    </span>
                                    {canOpenPacker && (
                                        <Link href="/packer" className="inline-flex items-center gap-1 text-[#0A66C2] font-semibold hover:underline">
                                            Buka halaman Packer <ArrowRight className="w-3 h-3" />
                                        </Link>
                                    )}
                                </div>
                            </div>
                        ))
                    )}
                </div>
            )}

            {subTab === 'HISTORY' && (
                <div className="space-y-3">
                    {history.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">Belum ada manifest yang selesai diproses Packer.</p>
                    ) : (
                        history.map((m) => (
                            <div key={m.id} className="border border-slate-200 rounded-md bg-white px-3 py-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="text-xs">
                                        <span className="font-mono font-bold text-slate-800">{m.manifestNumber}</span>
                                        <span className="text-slate-500">
                                            {' '}· penerima: <strong>{m.receivedByPackerName || '—'}</strong> · divalidasi{' '}
                                            {formatDateTime(m.packerConfirmedAt)}
                                        </span>
                                    </div>
                                    {m.summary.status === 'CONFIRMED_WITH_RETURNS' ? (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                                            {m.summary.returnedCount} dari {m.summary.totalItems} item dikembalikan ke QC · {m.summary.receivedCount} diterima
                                        </span>
                                    ) : (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            Lengkap · {m.summary.receivedCount} item diterima
                                        </span>
                                    )}
                                </div>
                                {m.summary.status === 'CONFIRMED_WITH_RETURNS' && (
                                    <p className="text-[11px] text-slate-500 mt-1.5">
                                        Barang yang fisiknya tidak diterima Packer sudah kembali ke tab <strong>Siap Diserahkan</strong> untuk
                                        diserahkan ulang.
                                    </p>
                                )}
                                {m.notes && <p className="text-[11px] text-slate-500 mt-1">Catatan: {m.notes}</p>}
                            </div>
                        ))
                    )}
                </div>
            )}
        </div>
    );
}

/** Barang yang paket sebelumnya masih di Stock Control, supaya diambil dulu (Issue #133). */
function PickNote({ stays }: { stays: PackerItemRow['stockControlStays'] }) {
    const note = pickFromStorageNote(stays);
    if (!note) return null;
    return (
        <div className="mt-1 flex items-start gap-1 text-[11px] font-medium text-amber-700">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {note}
        </div>
    );
}

function ItemTable({
    items,
    selected,
    onToggle,
    onToggleAll,
    readOnly = false,
    emptyText = 'Tidak ada barang.',
}: {
    items: PackerItemRow[];
    selected?: Set<string>;
    onToggle?: (id: string) => void;
    onToggleAll?: () => void;
    readOnly?: boolean;
    emptyText?: string;
}) {
    if (items.length === 0) {
        return <p className="text-xs text-slate-500 py-6 text-center">{emptyText}</p>;
    }

    return (
        <div className="border border-slate-200 rounded-md overflow-hidden">
            <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 text-left">
                    <tr>
                        {!readOnly && (
                            <th className="py-2 px-3 w-8">
                                <input
                                    type="checkbox"
                                    aria-label="Pilih semua"
                                    checked={!!selected && selected.size === items.length}
                                    onChange={() => onToggleAll?.()}
                                />
                            </th>
                        )}
                        <th className="py-2 px-3">RMA</th>
                        <th className="py-2 px-3">SKU / Produk</th>
                        <th className="py-2 px-3">Qty</th>
                        <th className="py-2 px-3">Keputusan QC</th>
                        {readOnly && <th className="py-2 px-3">Status Packer</th>}
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                    {items.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50">
                            {!readOnly && (
                                <td className="py-2 px-3">
                                    <input
                                        type="checkbox"
                                        checked={!!selected?.has(item.id)}
                                        onChange={() => onToggle?.(item.id)}
                                    />
                                </td>
                            )}
                            <td className="py-2 px-3 font-mono text-[11px]">{item.returnOrder.rmaNumber}</td>
                            <td className="py-2 px-3">
                                <div className="font-medium text-slate-800">{item.productName}</div>
                                <div className="text-[10px] text-slate-500 font-mono">{item.sku}</div>
                                <PickNote stays={item.stockControlStays} />
                            </td>
                            <td className="py-2 px-3">{item.quantity}<PcsNote item={item} /></td>
                            <td className="py-2 px-3">
                                {item.dispositionActions?.[0] ? (
                                    <DispositionBadge action={item.dispositionActions[0].actionType as never} />
                                ) : (
                                    <span className="text-slate-400">—</span>
                                )}
                            </td>
                            {readOnly && (
                                <td className="py-2 px-3">
                                    {item.packerReceivedAt ? (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            Diterima
                                        </span>
                                    ) : (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                            Menunggu
                                        </span>
                                    )}
                                </td>
                            )}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
