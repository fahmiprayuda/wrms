'use client';

import type { DispositionType } from '@/types/domain';
import { PrintLink } from '@/components/surat-jalan/print-link';
import React, { useMemo, useState } from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import {
    ClipboardCheck,
    Truck,
    Boxes,
    Search,
    Loader2,
    CheckCircle2,
    AlertCircle,
} from 'lucide-react';
import { ActionNotice, useCanPerform } from '@/components/ui/action-gate';
import { Button } from '@/components/ui/button';
import { DispositionBadge } from '@/components/ui/badge';
import { PcsNote } from '@/components/ui/pcs-note';
import type { QtyWithPcs } from '@/lib/units';

interface StaffOption {
    id: string;
    name: string;
    email: string;
    role: string;
}

interface ReturnItemRow extends QtyWithPcs {
    id: string;
    sku: string;
    productName: string;
    packageCode?: string | null;
    koli?: { weightKg: number | null } | null;
    packingStatus?: string;
    packerReceivedAt?: string | Date | null;
    returnOrder: { id: string; rmaNumber: string; trackingNumber: string; tradeType: string };
    dispositionActions?: Array<{ actionType: string }>;
}

interface IncomingManifest {
    id: string;
    manifestNumber: string;
    receivedByPackerId: string | null;
    receivedByPackerName: string | null;
    handedOverBy?: { id: string; name: string } | null;
    createdAt: string | Date;
    returnItems: ReturnItemRow[];
}

interface PackerClientViewProps {
    initialIncomingManifests: IncomingManifest[];
    currentUserId: string | null;
    canConfirmAny: boolean;
    initialReadyToPack: ReturnItemRow[];
    initialPacked: ReturnItemRow[];
    outboundStaff: StaffOption[];
}

type TabKey = 'incoming' | 'ready-to-pack' | 'packed';

function matchesSearch(item: ReturnItemRow, q: string) {
    if (!q.trim()) return true;
    const needle = q.trim().toLowerCase();
    return (
        item.sku.toLowerCase().includes(needle) ||
        item.productName.toLowerCase().includes(needle) ||
        item.returnOrder.rmaNumber.toLowerCase().includes(needle)
    );
}

export function PackerClientView({
    initialIncomingManifests,
    currentUserId,
    canConfirmAny,
    initialReadyToPack,
    initialPacked,
    outboundStaff,
}: PackerClientViewProps) {
    const router = useRouter();
    const canAct = useCanPerform('PACKER');
    const [tab, setTab] = useUrlTab<TabKey>('tab', ['incoming', 'ready-to-pack', 'packed'], 'incoming');

    const [incomingManifests, setIncomingManifests] = useState(initialIncomingManifests);
    // Per manifest: barang pending yang dipilih untuk diproses (default: tidak ada yang terpilih).
    const [pickedByManifest, setPickedByManifest] = useState<Record<string, Set<string>>>({});
    // Per manifest: catatan opsional untuk aksi "fisik tidak diterima, kembalikan ke QC".
    const [returnNotes, setReturnNotes] = useState<Record<string, string>>({});
    const [readyToPack, setReadyToPack] = useState(initialReadyToPack);
    const [packed, setPacked] = useState(initialPacked);

    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [selectedOutboundId, setSelectedOutboundId] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string; outboundManifestId?: string } | null>(null);
    const [weight, setWeight] = useState('');

    // Sinkronkan state lokal dengan data server setelah router.refresh() (props berubah).
    const [syncedProps, setSyncedProps] = useState({
        incoming: initialIncomingManifests,
        ready: initialReadyToPack,
        packed: initialPacked,
    });
    if (
        syncedProps.incoming !== initialIncomingManifests ||
        syncedProps.ready !== initialReadyToPack ||
        syncedProps.packed !== initialPacked
    ) {
        setSyncedProps({
            incoming: initialIncomingManifests,
            ready: initialReadyToPack,
            packed: initialPacked,
        });
        setIncomingManifests(initialIncomingManifests);
        setReadyToPack(initialReadyToPack);
        setPacked(initialPacked);
        setPickedByManifest({});
    }

    const currentList = tab === 'ready-to-pack' ? readyToPack : packed;
    const filtered = useMemo(
        () => currentList.filter((item) => matchesSearch(item, search)),
        [currentList, search]
    );

    const packedGroups = useMemo(() => {
        const groups = new Map<string, ReturnItemRow[]>();
        for (const item of filtered) {
            const key = item.packageCode || 'TANPA-KODE';
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(item);
        }
        return Array.from(groups.entries());
    }, [filtered]);

    function toggleSelect(id: string) {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    function switchTab(next: TabKey) {
        setTab(next);
        setSelected(new Set());
        setMessage(null);
        setSearch('');
    }

    function isPendingItem(item: ReturnItemRow) {
        return item.packingStatus === 'PENDING_PACKING' && !item.packerReceivedAt;
    }

    function getPicked(m: IncomingManifest): Set<string> {
        const pendingIds = new Set(m.returnItems.filter(isPendingItem).map((i) => i.id));
        return new Set([...(pickedByManifest[m.id] ?? [])].filter((id) => pendingIds.has(id)));
    }

    function togglePicked(m: IncomingManifest, itemId: string) {
        const next = new Set(getPicked(m));
        if (next.has(itemId)) next.delete(itemId);
        else next.add(itemId);
        setPickedByManifest((prev) => ({ ...prev, [m.id]: next }));
    }

    function toggleAllPending(m: IncomingManifest) {
        const pendingIds = m.returnItems.filter(isPendingItem).map((i) => i.id);
        const current = getPicked(m);
        setPickedByManifest((prev) => ({
            ...prev,
            [m.id]: current.size === pendingIds.length ? new Set() : new Set(pendingIds),
        }));
    }

    async function handleProcessManifest(m: IncomingManifest, action: 'receive' | 'return') {
        const ids = Array.from(getPicked(m));
        if (ids.length === 0) {
            setMessage({ type: 'error', text: 'Pilih minimal 1 barang yang masih menunggu diproses.' });
            return;
        }

        if (action === 'return') {
            if ((returnNotes[m.id]?.trim().length ?? 0) < 5) {
                setMessage({
                    type: 'error',
                    text: 'Catatan wajib diisi (minimal 5 karakter) saat mengembalikan barang ke QC, sebagai bahan investigasi.',
                });
                return;
            }
            if (
                !window.confirm(
                    `${ids.length} barang akan dikembalikan ke QC dan masuk room Investigasi karena fisiknya tidak diterima. Barang keluar dari manifest ini. Lanjutkan?`
                )
            ) {
                return;
            }
        }

        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/packer/handover', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(
                    action === 'receive'
                        ? { manifestId: m.id, receiveItemIds: ids }
                        : {
                            manifestId: m.id,
                            returnToQcItemIds: ids,
                            returnNotes: returnNotes[m.id]?.trim() || undefined,
                        }
                ),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal memproses penerimaan');

            setMessage({ type: 'success', text: json.message });
            setPickedByManifest((prev) => ({ ...prev, [m.id]: new Set() }));
            if (action === 'return') setReturnNotes((prev) => ({ ...prev, [m.id]: '' }));
            router.refresh();
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    async function handleRecordPacking() {
        if (selected.size === 0) {
            setMessage({ type: 'error', text: 'Pilih minimal 1 barang yang masuk dalam 1 box.' });
            return;
        }
        if (!(Number(weight.replace(',', '.')) > 0)) {
            setMessage({ type: 'error', text: 'Timbang box lalu isi beratnya (kg).' });
            return;
        }
        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/packer', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'record-packing',
                    returnItemIds: Array.from(selected),
                    weightKg: weight.replace(',', '.'),
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal mencatat packing');

            setReadyToPack((prev) => prev.filter((item) => !selected.has(item.id)));
            setSelected(new Set());
            setWeight('');
            router.refresh();
            setMessage({ type: 'success', text: `Berhasil dikemas dengan kode paket ${json.data.packageCode}.` });
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    async function handleCreateOutboundHandover() {
        if (selected.size === 0 || !selectedOutboundId) {
            setMessage({ type: 'error', text: 'Pilih minimal 1 box dan petugas Outbound penerima.' });
            return;
        }
        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/outbound-handover', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    receivedByOutboundId: selectedOutboundId,
                    returnItemIds: Array.from(selected),
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal menyerahkan ke Outbound');

            setPacked((prev) => prev.filter((item) => !selected.has(item.id)));
            setSelected(new Set());
            setMessage({
                type: 'success',
                outboundManifestId: json.data?.id,
                text: `${json.message} Outbound mengonfirmasi penerimaan di halaman Outbound.`,
            });
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    async function handleWeighKoli(packageCode: string) {
        const input = window.prompt(`Berat koli ${packageCode} (kg):`);
        if (!input) return;
        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/packer', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'weigh-koli', packageCode, weightKg: input.replace(',', '.') }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal menyimpan berat');
            setMessage({ type: 'success', text: json.message });
            router.refresh();
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    // Koli adalah box fisik: dipilih utuh, termasuk isi yang tersembunyi oleh pencarian.
    function toggleKoli(packageCode: string) {
        const ids = packed.filter((i) => i.packageCode === packageCode).map((i) => i.id);
        setSelected((prev) => {
            const next = new Set(prev);
            const all = ids.every((id) => next.has(id));
            ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
            return next;
        });
    }

    const tabs: Array<{ key: TabKey; label: string; count: number; icon: React.ComponentType<{ className?: string }> }> = [
        { key: 'incoming', label: 'Manifest Masuk (Validasi Packer)', count: incomingManifests.length, icon: ClipboardCheck },
        { key: 'ready-to-pack', label: 'Meja Kerja Packing', count: readyToPack.length, icon: Boxes },
        { key: 'packed', label: 'Siap ke Outbound', count: packed.length, icon: Truck },
    ];

    return (
        <div className="p-6 space-y-5 max-w-7xl mx-auto">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-lg font-bold text-slate-900">Packer</h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Validasi penerimaan dari QC → packing + timbang → serah terima ke Outbound. Serah terima dari QC dibuat di halaman QC Handover.
                    </p>
                </div>
            </div>

            <div className="flex gap-2 border-b border-slate-200">
                {tabs.map((t) => {
                    const Icon = t.icon;
                    const active = tab === t.key;
                    return (
                        <button
                            key={t.key}
                            onClick={() => switchTab(t.key)}
                            className={clsx(
                                'flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 -mb-px transition-colors',
                                active
                                    ? 'border-[#0A66C2] text-[#0A66C2]'
                                    : 'border-transparent text-slate-500 hover:text-slate-800'
                            )}
                        >
                            <Icon className="w-3.5 h-3.5" />
                            {t.label}
                            <span
                                className={clsx(
                                    'ml-1 px-1.5 py-0.2 rounded text-[10px] font-mono',
                                    active ? 'bg-blue-100 text-[#0A66C2]' : 'bg-slate-100 text-slate-500'
                                )}
                            >
                                {t.count}
                            </span>
                        </button>
                    );
                })}
            </div>

            <ActionNotice action="PACKER" />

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
                    {message.outboundManifestId && <PrintLink type="packer-outbound" id={message.outboundManifestId} />}
                </div>
            )}

            <div className="relative max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari RMA / SKU / produk..."
                    className="w-full pl-8 pr-3 py-2 rounded-md border border-slate-300 text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                />
            </div>

            {tab === 'incoming' && (
                <div className="space-y-4">
                    {incomingManifests.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">
                            Tidak ada manifest yang menunggu diproses Packer.
                        </p>
                    ) : (
                        incomingManifests.map((m) => {
                            const picked = getPicked(m);
                            const pendingItems = m.returnItems.filter(isPendingItem);
                            const receivedCount = m.returnItems.filter((i) => !!i.packerReceivedAt).length;
                            const canProcess = canAct && (canConfirmAny || m.receivedByPackerId === currentUserId);
                            return (
                                <div key={m.id} className="border border-slate-200 rounded-md overflow-hidden bg-white">
                                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200">
                                        <div className="text-xs">
                                            <span className="font-mono font-bold text-slate-800">{m.manifestNumber}</span>
                                            <span className="text-slate-500">
                                                {' '}· diserahkan oleh {m.handedOverBy?.name || '—'} · penerima:{' '}
                                                <strong>{m.receivedByPackerName || '—'}</strong>
                                            </span>
                                        </div>
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                            {pendingItems.length} menunggu · {receivedCount} diterima
                                        </span>
                                    </div>
                                    {canAct && !canProcess && (
                                        <p className="px-3 py-1.5 text-[11px] text-amber-700 bg-amber-50 border-b border-amber-100">
                                            Hanya {m.receivedByPackerName || 'petugas Packer yang ditunjuk'} yang dapat memproses manifest ini.
                                        </p>
                                    )}
                                    <fieldset disabled={!canProcess} className="min-w-0">
                                        <IncomingItemTable
                                            items={m.returnItems}
                                            picked={picked}
                                            isPending={isPendingItem}
                                            onToggle={(id) => togglePicked(m, id)}
                                            onToggleAll={() => toggleAllPending(m)}
                                        />
                                        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-t border-slate-100 bg-slate-50/60">
                                            <Button
                                                size="sm"
                                                disabled={isSubmitting || !canProcess || picked.size === 0}
                                                onClick={() => handleProcessManifest(m, 'receive')}
                                            >
                                                {isSubmitting ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : (
                                                    `Terima Fisik (${picked.size})`
                                                )}
                                            </Button>
                                            <input
                                                value={returnNotes[m.id] ?? ''}
                                                onChange={(e) => setReturnNotes((prev) => ({ ...prev, [m.id]: e.target.value }))}
                                                placeholder="Alasan wajib untuk pengembalian ke QC (bahan investigasi)"
                                                className="px-3 py-1.5 rounded-md border border-slate-300 text-xs w-72"
                                            />
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                disabled={
                                                    isSubmitting ||
                                                    !canProcess ||
                                                    picked.size === 0 ||
                                                    (returnNotes[m.id]?.trim().length ?? 0) < 5
                                                }
                                                onClick={() => handleProcessManifest(m, 'return')}
                                            >
                                                Actual fisik tidak diterima, kembalikan ke QC ({picked.size})
                                            </Button>
                                        </div>
                                    </fieldset>
                                    <p className="px-3 py-2 text-[11px] text-slate-500 border-t border-slate-100">
                                        Penerimaan boleh sebagian. Barang yang tidak dipilih tetap menunggu di manifest ini sampai
                                        diterima atau dikembalikan ke QC. Manifest selesai otomatis saat tidak ada lagi barang menunggu.
                                    </p>
                                </div>
                            );
                        })
                    )}
                </div>
            )}

            {tab === 'ready-to-pack' && (
                <fieldset disabled={!canAct} className="min-w-0 space-y-3">
                    <ItemTable items={filtered} selected={selected} onToggle={toggleSelect} />
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                        <input
                            value={weight}
                            onChange={(e) => setWeight(e.target.value)}
                            inputMode="decimal"
                            aria-label="Berat koli (kg)"
                            placeholder="Berat koli (kg)"
                            className="px-3 py-1.5 rounded-md border border-slate-300 text-xs w-36"
                        />
                        <Button onClick={handleRecordPacking} disabled={isSubmitting} size="sm">
                            {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Selesai Dikemas (1 Box)'}
                        </Button>
                        <span className="text-[11px] text-slate-500">
                            Centang semua barang yang masuk dalam 1 box yang sama, lalu klik tombol ini.
                        </span>
                    </div>
                </fieldset>
            )}

            {tab === 'packed' && (
                <fieldset disabled={!canAct} className="min-w-0 space-y-4">
                    {packedGroups.length === 0 && (
                        <p className="text-xs text-slate-500 py-6 text-center">Belum ada box yang siap diserahkan ke Outbound.</p>
                    )}
                    {packedGroups.map(([packageCode, items]) => (
                        <div key={packageCode} className="border border-slate-200 rounded-md overflow-hidden">
                            <div className="bg-slate-50 px-3 py-2 text-xs font-mono font-semibold text-slate-700 flex items-center justify-between">
                                <label className="flex items-center gap-2">
                                    <input
                                        type="checkbox"
                                        checked={packed
                                            .filter((i) => i.packageCode === packageCode)
                                            .every((i) => selected.has(i.id))}
                                        onChange={() => toggleKoli(packageCode)}
                                    />
                                    📦 {packageCode}
                                </label>
                                <span className="flex items-center gap-2 text-[10px] text-slate-500">
                                    {items.length} item ·{' '}
                                    {items[0].koli?.weightKg != null ? (
                                        `${items[0].koli.weightKg} kg`
                                    ) : (
                                        <Button size="sm" variant="outline" disabled={isSubmitting} onClick={() => handleWeighKoli(packageCode)}>
                                            Timbang
                                        </Button>
                                    )}
                                </span>
                            </div>
                            <ItemTable items={items} selected={selected} onToggle={() => toggleKoli(packageCode)} compact />
                        </div>
                    ))}
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                        <select
                            value={selectedOutboundId}
                            onChange={(e) => setSelectedOutboundId(e.target.value)}
                            className="px-3 py-2 rounded-md border border-slate-300 text-xs"
                        >
                            <option value="">Pilih Petugas Outbound...</option>
                            {outboundStaff.map((s) => (
                                <option key={s.id} value={s.id}>
                                    {s.name}
                                </option>
                            ))}
                        </select>
                        <Button onClick={handleCreateOutboundHandover} disabled={isSubmitting} size="sm">
                            {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Serahkan ke Outbound'}
                        </Button>
                    </div>
                </fieldset>
            )}
        </div>
    );
}

function IncomingItemTable({
    items,
    picked,
    isPending,
    onToggle,
    onToggleAll,
}: {
    items: ReturnItemRow[];
    picked: Set<string>;
    isPending: (item: ReturnItemRow) => boolean;
    onToggle: (id: string) => void;
    onToggleAll: () => void;
}) {
    const pendingCount = items.filter(isPending).length;

    if (items.length === 0) {
        return <p className="text-xs text-slate-500 py-6 text-center">Tidak ada barang pada manifest ini.</p>;
    }

    return (
        <div className="overflow-hidden">
            <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 text-left">
                    <tr>
                        <th className="py-2 px-3 w-8">
                            <input
                                type="checkbox"
                                aria-label="Pilih semua barang yang menunggu"
                                disabled={pendingCount === 0}
                                checked={pendingCount > 0 && picked.size === pendingCount}
                                onChange={onToggleAll}
                            />
                        </th>
                        <th className="py-2 px-3">RMA</th>
                        <th className="py-2 px-3">SKU / Produk</th>
                        <th className="py-2 px-3">Qty</th>
                        <th className="py-2 px-3">Disposisi</th>
                        <th className="py-2 px-3">Status</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                    {items.map((item) => {
                        const pending = isPending(item);
                        return (
                            <tr key={item.id} className={pending ? 'hover:bg-slate-50' : 'bg-slate-50/60 text-slate-500'}>
                                <td className="py-2 px-3">
                                    <input
                                        type="checkbox"
                                        disabled={!pending}
                                        checked={picked.has(item.id)}
                                        onChange={() => onToggle(item.id)}
                                    />
                                </td>
                                <td className="py-2 px-3 font-mono text-[11px]">{item.returnOrder.rmaNumber}</td>
                                <td className="py-2 px-3">
                                    <div className="font-medium text-slate-800">{item.productName}</div>
                                    <div className="text-[10px] text-slate-500 font-mono">{item.sku}</div>
                                </td>
                                <td className="py-2 px-3">{item.quantity}<PcsNote item={item} /></td>
                                <td className="py-2 px-3">
                                    {item.dispositionActions?.[0] ? (
                                        <DispositionBadge action={item.dispositionActions[0].actionType as DispositionType} />
                                    ) : (
                                        <span className="text-slate-400">—</span>
                                    )}
                                </td>
                                <td className="py-2 px-3">
                                    {pending ? (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                            Menunggu
                                        </span>
                                    ) : (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            Diterima
                                        </span>
                                    )}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

function ItemTable({
    items,
    selected,
    onToggle,
    compact = false,
}: {
    items: ReturnItemRow[];
    selected: Set<string>;
    onToggle: (id: string) => void;
    compact?: boolean;
}) {
    if (items.length === 0 && !compact) {
        return <p className="text-xs text-slate-500 py-6 text-center">Tidak ada barang di antrean ini.</p>;
    }

    return (
        <div className="border border-slate-200 rounded-md overflow-hidden">
            <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 text-left">
                    <tr>
                        <th className="py-2 px-3 w-8"></th>
                        <th className="py-2 px-3">RMA</th>
                        <th className="py-2 px-3">SKU / Produk</th>
                        <th className="py-2 px-3">Qty</th>
                        <th className="py-2 px-3">Disposisi</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                    {items.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3">
                                <input
                                    type="checkbox"
                                    checked={selected.has(item.id)}
                                    onChange={() => onToggle(item.id)}
                                />
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px]">{item.returnOrder.rmaNumber}</td>
                            <td className="py-2 px-3">
                                <div className="font-medium text-slate-800">{item.productName}</div>
                                <div className="text-[10px] text-slate-500 font-mono">{item.sku}</div>
                            </td>
                            <td className="py-2 px-3">{item.quantity}<PcsNote item={item} /></td>
                            <td className="py-2 px-3">
                                {item.dispositionActions?.[0] ? (
                                    <DispositionBadge action={item.dispositionActions[0].actionType as DispositionType} />
                                ) : (
                                    <span className="text-slate-400">—</span>
                                )}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
