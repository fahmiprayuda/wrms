'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import {
    PackageCheck,
    ClipboardCheck,
    Truck,
    Boxes,
    Search,
    Loader2,
    CheckCircle2,
    AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DispositionBadge } from '@/components/ui/badge';

interface StaffOption {
    id: string;
    name: string;
    email: string;
    role: string;
}

interface ReturnItemRow {
    id: string;
    sku: string;
    productName: string;
    quantity: number;
    packageCode?: string | null;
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
    initialPendingHandover: ReturnItemRow[];
    initialIncomingManifests: IncomingManifest[];
    currentUserId: string | null;
    canConfirmAny: boolean;
    initialReadyToPack: ReturnItemRow[];
    initialPacked: ReturnItemRow[];
    packerStaff: StaffOption[];
    outboundStaff: StaffOption[];
}

type TabKey = 'pending-handover' | 'incoming' | 'ready-to-pack' | 'packed';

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
    initialPendingHandover,
    initialIncomingManifests,
    currentUserId,
    canConfirmAny,
    initialReadyToPack,
    initialPacked,
    packerStaff,
    outboundStaff,
}: PackerClientViewProps) {
    const router = useRouter();
    const [tab, setTab] = useState<TabKey>('pending-handover');

    const [pendingHandover, setPendingHandover] = useState(initialPendingHandover);
    const [incomingManifests, setIncomingManifests] = useState(initialIncomingManifests);
    // Per manifest: ID barang yang dicentang "diterima fisik". Default: semua tercentang.
    const [receivedChecks, setReceivedChecks] = useState<Record<string, Set<string>>>({});
    const [readyToPack, setReadyToPack] = useState(initialReadyToPack);
    const [packed, setPacked] = useState(initialPacked);

    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [selectedPackerId, setSelectedPackerId] = useState('');
    const [selectedOutboundId, setSelectedOutboundId] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [lastOutboundManifestId, setLastOutboundManifestId] = useState<string | null>(null);
    const [reconciliationResults, setReconciliationResults] = useState<
        Array<{ returnItemId: string; outcome: string; reason?: string | null }>
    >([]);

    // Sinkronkan state lokal dengan data server setelah router.refresh() (props berubah).
    const [syncedProps, setSyncedProps] = useState({
        pending: initialPendingHandover,
        incoming: initialIncomingManifests,
        ready: initialReadyToPack,
        packed: initialPacked,
    });
    if (
        syncedProps.pending !== initialPendingHandover ||
        syncedProps.incoming !== initialIncomingManifests ||
        syncedProps.ready !== initialReadyToPack ||
        syncedProps.packed !== initialPacked
    ) {
        setSyncedProps({
            pending: initialPendingHandover,
            incoming: initialIncomingManifests,
            ready: initialReadyToPack,
            packed: initialPacked,
        });
        setPendingHandover(initialPendingHandover);
        setIncomingManifests(initialIncomingManifests);
        setReadyToPack(initialReadyToPack);
        setPacked(initialPacked);
        setReceivedChecks({});
    }

    const currentList = tab === 'pending-handover' ? pendingHandover : tab === 'ready-to-pack' ? readyToPack : packed;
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

    async function handleCreatePackerHandover() {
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
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal menyerahkan ke Packer');

            setPendingHandover((prev) => prev.filter((item) => !selected.has(item.id)));
            setSelected(new Set());
            setMessage({
                type: 'success',
                text: `${json.message} Barang baru masuk Meja Kerja Packing setelah petugas Packer yang ditunjuk memvalidasi penerimaan fisik di tab "Manifest Masuk".`,
            });
            router.refresh();
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    function getChecked(m: IncomingManifest): Set<string> {
        return receivedChecks[m.id] ?? new Set(m.returnItems.map((i) => i.id));
    }

    function toggleReceived(m: IncomingManifest, itemId: string) {
        const next = new Set(getChecked(m));
        if (next.has(itemId)) next.delete(itemId);
        else next.add(itemId);
        setReceivedChecks((prev) => ({ ...prev, [m.id]: next }));
    }

    async function handleValidateManifest(m: IncomingManifest) {
        const checked = getChecked(m);
        const shortage = m.returnItems.length - checked.size;
        if (
            shortage > 0 &&
            !window.confirm(
                `${shortage} barang tidak dicentang (tidak diterima fisik). Barang tersebut akan dikembalikan ke antrean serah terima QC. Lanjutkan?`
            )
        ) {
            return;
        }

        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/packer/handover', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ manifestId: m.id, receivedItemIds: Array.from(checked) }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal memvalidasi penerimaan');

            setMessage({ type: 'success', text: json.message });
            setIncomingManifests((prev) => prev.filter((x) => x.id !== m.id));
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
        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/packer', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'record-packing', returnItemIds: Array.from(selected) }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal mencatat packing');

            setReadyToPack((prev) => prev.filter((item) => !selected.has(item.id)));
            setSelected(new Set());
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

            setLastOutboundManifestId(json.data.id);
            setPacked((prev) => prev.filter((item) => !selected.has(item.id)));
            setSelected(new Set());
            setMessage({ type: 'success', text: `${json.message} Klik "Konfirmasi Diterima Outbound" untuk melanjutkan.` });
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    async function handleConfirmOutboundReceipt() {
        if (!lastOutboundManifestId) return;
        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/outbound-handover', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ manifestId: lastOutboundManifestId }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal konfirmasi penerimaan');

            setReconciliationResults(json.data?.results || []);
            setMessage({ type: 'success', text: 'Barang resmi diterima tim Outbound. Hasil reconciliation di bawah.' });
            setLastOutboundManifestId(null);
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    const tabs: Array<{ key: TabKey; label: string; count: number; icon: React.ComponentType<{ className?: string }> }> = [
        { key: 'pending-handover', label: 'Menunggu Serah Terima', count: pendingHandover.length, icon: PackageCheck },
        { key: 'incoming', label: 'Manifest Masuk (Validasi Packer)', count: incomingManifests.length, icon: ClipboardCheck },
        { key: 'ready-to-pack', label: 'Meja Kerja Packing', count: readyToPack.length, icon: Boxes },
        { key: 'packed', label: 'Siap ke Outbound', count: packed.length, icon: Truck },
    ];

    return (
        <div className="p-6 space-y-5 max-w-7xl mx-auto">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-lg font-bold text-slate-900">Packer & Outbound</h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Keputusan ship-out di QC (Return to MP / Customer) → serah terima QC → Packer → Outbound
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

            {tab === 'pending-handover' && (
                <div className="space-y-3">
                    <ItemTable items={filtered} selected={selected} onToggle={toggleSelect} />
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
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
                        <Button onClick={handleCreatePackerHandover} disabled={isSubmitting} size="sm">
                            {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Serahkan ke Packer'}
                        </Button>
                    </div>
                </div>
            )}

            {tab === 'incoming' && (
                <div className="space-y-4">
                    {incomingManifests.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">
                            Tidak ada manifest yang menunggu validasi Packer.
                        </p>
                    ) : (
                        incomingManifests.map((m) => {
                            const checked = getChecked(m);
                            const canConfirm = canConfirmAny || m.receivedByPackerId === currentUserId;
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
                                        <Button
                                            size="sm"
                                            disabled={isSubmitting || !canConfirm}
                                            onClick={() => handleValidateManifest(m)}
                                        >
                                            {isSubmitting ? (
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                                `Validasi Penerimaan (${checked.size}/${m.returnItems.length})`
                                            )}
                                        </Button>
                                    </div>
                                    {!canConfirm && (
                                        <p className="px-3 py-1.5 text-[11px] text-amber-700 bg-amber-50 border-b border-amber-100">
                                            Hanya {m.receivedByPackerName || 'petugas Packer yang ditunjuk'} yang dapat memvalidasi manifest ini.
                                        </p>
                                    )}
                                    <ItemTable
                                        items={m.returnItems}
                                        selected={checked}
                                        onToggle={(id) => toggleReceived(m, id)}
                                    />
                                    <p className="px-3 py-2 text-[11px] text-slate-500 border-t border-slate-100">
                                        Centang hanya barang yang fisiknya benar-benar ada di tangan Packer. Yang tidak dicentang
                                        dikembalikan ke antrean serah terima QC.
                                    </p>
                                </div>
                            );
                        })
                    )}
                </div>
            )}

            {tab === 'ready-to-pack' && (
                <div className="space-y-3">
                    <ItemTable items={filtered} selected={selected} onToggle={toggleSelect} />
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                        <Button onClick={handleRecordPacking} disabled={isSubmitting} size="sm">
                            {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Selesai Dikemas (1 Box)'}
                        </Button>
                        <span className="text-[11px] text-slate-500">
                            Centang semua barang yang masuk dalam 1 box yang sama, lalu klik tombol ini.
                        </span>
                    </div>
                </div>
            )}

            {tab === 'packed' && (
                <div className="space-y-4">
                    {packedGroups.length === 0 && (
                        <p className="text-xs text-slate-500 py-6 text-center">Belum ada box yang siap diserahkan ke Outbound.</p>
                    )}
                    {packedGroups.map(([packageCode, items]) => (
                        <div key={packageCode} className="border border-slate-200 rounded-md overflow-hidden">
                            <div className="bg-slate-50 px-3 py-2 text-xs font-mono font-semibold text-slate-700 flex items-center justify-between">
                                <span>📦 {packageCode}</span>
                                <span className="text-[10px] text-slate-500">{items.length} item</span>
                            </div>
                            <ItemTable items={items} selected={selected} onToggle={toggleSelect} compact />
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
                        {lastOutboundManifestId && (
                            <Button onClick={handleConfirmOutboundReceipt} disabled={isSubmitting} variant="outline" size="sm">
                                Konfirmasi Diterima Outbound
                            </Button>
                        )}
                    </div>

                    {reconciliationResults.length > 0 && (
                        <div className="space-y-1.5 pt-3 border-t border-slate-200">
                            <p className="text-[11px] font-semibold text-slate-600 uppercase">
                                Hasil Reconciliation vs Jadwal RL
                            </p>
                            {reconciliationResults.map((r) => (
                                <div
                                    key={r.returnItemId}
                                    className={clsx(
                                        'flex items-start gap-2 px-2.5 py-1.5 rounded text-[11px]',
                                        r.outcome === 'MATCHED' || r.outcome === 'RELEASED'
                                            ? 'bg-emerald-50 text-emerald-800'
                                            : 'bg-rose-50 text-rose-800'
                                    )}
                                >
                                    <span className="font-mono font-semibold shrink-0">
                                        {r.outcome === 'MATCHED' || r.outcome === 'RELEASED' ? 'Released' : `HOLD`}
                                    </span>
                                    {r.reason && <span className="truncate">{r.reason}</span>}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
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
                            <td className="py-2 px-3">{item.quantity}</td>
                            <td className="py-2 px-3">
                                {item.dispositionActions?.[0] ? (
                                    <DispositionBadge action={item.dispositionActions[0].actionType as any} />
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
