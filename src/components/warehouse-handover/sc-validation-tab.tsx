'use client';

import type { ReturnItem } from '@prisma/client';
import { totalUnits } from '@/lib/units';
import type { ScDiscrepancyOrder, WarehouseManifestView } from '@/types/views';
import React, { useMemo, useState } from 'react';
import { CheckCircle2, AlertCircle, Loader2, Scale } from 'lucide-react';
import { clsx } from 'clsx';
import { Button } from '@/components/ui/button';
import { WEIGHT_DISCREPANCY_ABSOLUTE_KG, WEIGHT_DISCREPANCY_PERCENT } from '@/constants/rma';
import { getDispositionStrategy } from '@/services/strategies/disposition-strategy';

const ACTION_TYPE_OPTIONS = [
    { value: 'RESTOCK', label: 'Restock' },
    { value: 'CLEARANCE_SALE', label: 'Clearance Sale' },
    { value: 'QUARANTINE', label: 'Karantina / Dispute' },
    { value: 'SCRAP', label: 'Scrap' },
];

interface Bin {
    id: string;
    code: string;
    label: string;
    binType: string;
}

type ScItem = ReturnItem;

interface ItemDecision {
    actionType: string;
    destinationBinId: string;
    merchantDispatchTrackingNumber: string;
}

interface PutawayPayload {
    orderId: string;
    shipmentId: string | null;
    actualWeightKg: number;
    actualQty: number;
    items: Array<Omit<ItemDecision, 'merchantDispatchTrackingNumber'> & {
        returnItemId: string;
        merchantDispatchTrackingNumber: string | null;
    }>;
}

function computeMatch(declaredWeightKg: number, actualWeightKg: number, expectedQty: number, actualQty: number) {
    const weightDelta = Math.abs(actualWeightKg - declaredWeightKg);
    const tolerance = Math.max(WEIGHT_DISCREPANCY_ABSOLUTE_KG, declaredWeightKg * WEIGHT_DISCREPANCY_PERCENT);
    const isMatch = actualQty === expectedQty && weightDelta <= tolerance;
    return { weightDelta, tolerance, isMatch };
}

/** Barang ship-out (packingStatus != NOT_APPLICABLE) diputuskan di QC & lewat Packer, bukan SC. */
function scRouteItems<T extends { packingStatus?: string | null }>(items: T[] | undefined | null) {
    return (items || []).filter((i) => !i.packingStatus || i.packingStatus === 'NOT_APPLICABLE');
}

function buildEntriesFromManifests(manifests: WarehouseManifestView[]) {
    const entries: Array<{
        key: string;
        orderId: string;
        shipmentId: string | null;
        rmaNumber: string;
        declaredWeightKg: number;
        expectedQty: number;
        items: ScItem[];
    }> = [];

    for (const mnf of manifests || []) {
        if (mnf.scConfirmedAt) continue; // sudah pernah diproses sepenuhnya

        for (const sh of mnf.returnShipments || []) {
            if (sh.scValidationStatus !== 'PENDING') continue;
            const items = scRouteItems(sh.returnOrder?.returnItems);
            if (items.length === 0) continue;
            entries.push({
                key: `sh-${sh.id}`,
                orderId: sh.returnOrderId,
                shipmentId: sh.id,
                rmaNumber: sh.returnOrder?.rmaNumber || '—',
                declaredWeightKg: sh.weightKg || 0,
                expectedQty: totalUnits(items),
                items,
            });
        }

        for (const ord of mnf.returnOrders || []) {
            if (ord.scValidationStatus !== 'PENDING') continue;
            const items = scRouteItems(ord.returnItems);
            if (items.length === 0) continue;
            entries.push({
                key: `ord-${ord.id}`,
                orderId: ord.id,
                shipmentId: null,
                rmaNumber: ord.rmaNumber,
                declaredWeightKg: ord.weightKg || 0,
                expectedQty: totalUnits(items),
                items,
            });
        }
    }

    return entries;
}

function ItemDispositionRow({
    item,
    bins,
    value,
    onChange,
}: {
    item: ScItem;
    bins: Bin[];
    value: { actionType: string; destinationBinId: string; merchantDispatchTrackingNumber: string };
    onChange: (v: { actionType: string; destinationBinId: string; merchantDispatchTrackingNumber: string }) => void;
}) {
    const recommendation = useMemo(() => {
        try {
            if (!item.currentGrade) return null;
            return getDispositionStrategy(item.ownershipType).determine(item.currentGrade);
        } catch {
            return null;
        }
    }, [item.ownershipType, item.currentGrade]);

    const filteredBins = bins; // SC bebas pilih bin manapun; rekomendasi hanya penanda

    return (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 py-2 border-t border-slate-100 first:border-t-0">
            <div className="text-xs">
                <div className="font-medium text-slate-800">{item.productName}</div>
                <div className="text-[10px] text-slate-500 font-mono">{item.sku} · {item.quantity} unit</div>
                {recommendation && (
                    <div className="text-[10px] text-blue-600 mt-0.5">
                        Rekomendasi Strategy: {recommendation.actionType} → {recommendation.targetBinType}
                    </div>
                )}
            </div>
            <select
                value={value.actionType}
                onChange={(e) => onChange({ ...value, actionType: e.target.value })}
                className="px-2 py-1.5 rounded border border-slate-300 text-xs"
            >
                <option value="">Pilih Disposisi...</option>
                {ACTION_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                        {opt.label}
                    </option>
                ))}
            </select>
            <select
                value={value.destinationBinId}
                onChange={(e) => onChange({ ...value, destinationBinId: e.target.value })}
                className="px-2 py-1.5 rounded border border-slate-300 text-xs"
            >
                <option value="">Pilih Bin Tujuan...</option>
                {filteredBins.map((bin) => (
                    <option key={bin.id} value={bin.id}>
                        {bin.code} — {bin.label} ({bin.binType})
                    </option>
                ))}
            </select>
        </div>
    );
}

function EntryCard({
    entry,
    bins,
    onSubmit,
    isSubmitting,
}: {
    entry: ReturnType<typeof buildEntriesFromManifests>[number];
    bins: Bin[];
    onSubmit: (payload: PutawayPayload) => void;
    isSubmitting: boolean;
}) {
    const [actualWeightKg, setActualWeightKg] = useState('');
    const [actualQty, setActualQty] = useState(String(entry.expectedQty));
    const [itemDecisions, setItemDecisions] = useState<Record<string, ItemDecision>>(() => {
        const init: Record<string, ItemDecision> = {};
        for (const item of entry.items) {
            init[item.id] = { actionType: '', destinationBinId: '', merchantDispatchTrackingNumber: '' };
        }
        return init;
    });

    const weightNum = parseFloat(actualWeightKg);
    const qtyNum = parseInt(actualQty, 10);
    const preview =
        !isNaN(weightNum) && !isNaN(qtyNum)
            ? computeMatch(entry.declaredWeightKg, weightNum, entry.expectedQty, qtyNum)
            : null;

    const allDecisionsFilled = entry.items.every(
        (item) => itemDecisions[item.id]?.actionType && itemDecisions[item.id]?.destinationBinId
    );

    function handleSubmit() {
        if (isNaN(weightNum) || isNaN(qtyNum)) return;
        onSubmit({
            orderId: entry.orderId,
            shipmentId: entry.shipmentId,
            actualWeightKg: weightNum,
            actualQty: qtyNum,
            items: entry.items.map((item) => ({
                returnItemId: item.id,
                actionType: itemDecisions[item.id].actionType,
                destinationBinId: itemDecisions[item.id].destinationBinId,
                merchantDispatchTrackingNumber: itemDecisions[item.id].merchantDispatchTrackingNumber || null,
            })),
        });
    }

    return (
        <div className="bg-white rounded-lg border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
                <div>
                    <span className="text-xs font-bold text-slate-800">{entry.rmaNumber}</span>
                    <span className="text-[10px] text-slate-500 ml-2">
                        Deklarasi QC: {entry.declaredWeightKg} kg · Expected qty: {entry.expectedQty} unit
                    </span>
                </div>
                {preview && (
                    <span
                        className={clsx(
                            'text-[10px] font-semibold px-2 py-1 rounded-full flex items-center gap-1',
                            preview.isMatch ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                        )}
                    >
                        {preview.isMatch ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
                        {preview.isMatch ? 'Sesuai' : `Discrepancy (Δ${preview.weightDelta.toFixed(3)}kg)`}
                    </span>
                )}
            </div>

            <div className="grid grid-cols-2 gap-3">
                <div>
                    <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">
                        Berat Aktual (kg)
                    </label>
                    <input
                        type="number"
                        step="0.01"
                        value={actualWeightKg}
                        onChange={(e) => setActualWeightKg(e.target.value)}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                        placeholder="0.00"
                    />
                </div>
                <div>
                    <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">Qty Aktual</label>
                    <input
                        type="number"
                        value={actualQty}
                        onChange={(e) => setActualQty(e.target.value)}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                    />
                </div>
            </div>

            {preview?.isMatch && (
                <div className="space-y-1">
                    <div className="text-[10px] font-semibold text-slate-600 uppercase">Keputusan Disposisi per Barang</div>
                    {entry.items.map((item) => (
                        <ItemDispositionRow
                            key={item.id}
                            item={item}
                            bins={bins}
                            value={itemDecisions[item.id]}
                            onChange={(v) => setItemDecisions((prev) => ({ ...prev, [item.id]: v }))}
                        />
                    ))}
                </div>
            )}

            <Button
                size="sm"
                disabled={!preview || isSubmitting || (preview.isMatch && !allDecisionsFilled)}
                onClick={handleSubmit}
            >
                {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Submit Validasi'}
            </Button>
        </div>
    );
}

export function ScValidationTab({
    manifests,
    bins,
    onDone,
}: {
    manifests: WarehouseManifestView[];
    bins: Bin[];
    scStaff?: { id: string; name: string }[];
    onDone: () => void;
}) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const entries = useMemo(() => buildEntriesFromManifests(manifests), [manifests]);

    // kumpulkan manifestId per entry (butuh untuk payload)
    const manifestIdByOrderId = useMemo(() => {
        const map: Record<string, string> = {};
        for (const mnf of manifests || []) {
            for (const sh of mnf.returnShipments || []) {
                map[`sh-${sh.id}`] = mnf.id;
            }
            for (const ord of mnf.returnOrders || []) {
                map[`ord-${ord.id}`] = mnf.id;
            }
        }
        return map;
    }, [manifests]);

    async function handleSubmit(entryKey: string, payload: PutawayPayload) {
        const manifestId = manifestIdByOrderId[entryKey];
        if (!manifestId) {
            setMessage({ type: 'error', text: 'Manifest untuk entry ini tidak ditemukan.' });
            return;
        }

        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/warehouse-handover/receive', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ manifestId, entries: [payload] }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal submit validasi');

            setMessage({ type: 'success', text: json.message });
            onDone();
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-slate-500">
                <Scale className="w-4 h-4" />
                <span>
                    Validasi fisik (qty + berat) vs deklarasi QC. Kalau sesuai, barang langsung di-putaway dalam 1 aksi.
                </span>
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

            {entries.length === 0 ? (
                <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-xs text-slate-400">
                    Tidak ada manifest yang menunggu validasi.
                </div>
            ) : (
                entries.map((entry) => (
                    <EntryCard
                        key={entry.key}
                        entry={entry}
                        bins={bins}
                        isSubmitting={isSubmitting}
                        onSubmit={(payload) => handleSubmit(entry.key, payload)}
                    />
                ))
            )}
        </div>
    );
}

export function DiscrepancyTab({
    discrepancies,
    bins,
    onDone,
}: {
    discrepancies: ScDiscrepancyOrder[];
    bins: Bin[];
    scStaff?: { id: string; name: string }[];
    onDone: () => void;
}) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    async function handleResolve(order: ScDiscrepancyOrder, payload: PutawayPayload, note: string) {
        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/warehouse-handover/resolve-discrepancy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...payload, discrepancyResolutionNote: note }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal menyelesaikan discrepancy');

            setMessage({ type: 'success', text: json.message });
            onDone();
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    return (
        <div className="space-y-4">
            {message && (
                <div
                    className={clsx(
                        'flex items-start gap-2 px-3 py-2 rounded-md text-xs border',
                        message.type === 'success'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                    )}
                >
                    <span>{message.text}</span>
                </div>
            )}

            {discrepancies.length === 0 ? (
                <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-xs text-slate-400">
                    Tidak ada discrepancy yang perlu diselesaikan. 🎉
                </div>
            ) : (
                discrepancies.map((order) => {
                    const scItems = scRouteItems(order.returnItems);
                    const expectedQty = totalUnits(scItems);
                    const entry = {
                        orderId: order.id,
                        shipmentId: order.shipments?.[0]?.id || null,
                        expectedQty,
                        declaredWeightKg: order.weightKg || 0,
                        items: scItems,
                    };
                    return (
                        <div key={order.id} className="bg-white rounded-lg border border-rose-200 p-4 space-y-3">
                            <div>
                                <span className="text-xs font-bold text-slate-800">{order.rmaNumber}</span>
                                <p className="text-[11px] text-rose-700 mt-1">{order.scDiscrepancyNotes}</p>
                            </div>
                            <ResolveForm entry={entry} bins={bins} isSubmitting={isSubmitting} onSubmit={(payload, note) => handleResolve(order, payload, note)} />
                        </div>
                    );
                })
            )}
        </div>
    );
}

function ResolveForm({
    entry,
    bins,
    isSubmitting,
    onSubmit,
}: {
    entry: { orderId: string; shipmentId: string | null; expectedQty: number; declaredWeightKg: number; items: ScItem[] };
    bins: Bin[];
    isSubmitting: boolean;
    onSubmit: (payload: PutawayPayload, note: string) => void;
}) {
    const [actualWeightKg, setActualWeightKg] = useState('');
    const [actualQty, setActualQty] = useState(String(entry.expectedQty));
    const [note, setNote] = useState('');
    const [itemDecisions, setItemDecisions] = useState<Record<string, ItemDecision>>(() => {
        const init: Record<string, ItemDecision> = {};
        for (const item of entry.items) {
            init[item.id] = { actionType: '', destinationBinId: '', merchantDispatchTrackingNumber: '' };
        }
        return init;
    });

    const weightNum = parseFloat(actualWeightKg);
    const qtyNum = parseInt(actualQty, 10);
    const preview =
        !isNaN(weightNum) && !isNaN(qtyNum)
            ? computeMatch(entry.declaredWeightKg, weightNum, entry.expectedQty, qtyNum)
            : null;

    const allDecisionsFilled = entry.items.every(
        (item) => itemDecisions[item.id]?.actionType && itemDecisions[item.id]?.destinationBinId
    );

    return (
        <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="grid grid-cols-2 gap-3">
                <input
                    type="number"
                    step="0.01"
                    value={actualWeightKg}
                    onChange={(e) => setActualWeightKg(e.target.value)}
                    placeholder="Berat aktual baru (kg)"
                    className="px-2 py-1.5 rounded border border-slate-300 text-xs"
                />
                <input
                    type="number"
                    value={actualQty}
                    onChange={(e) => setActualQty(e.target.value)}
                    placeholder="Qty aktual baru"
                    className="px-2 py-1.5 rounded border border-slate-300 text-xs"
                />
            </div>
            <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Catatan resolusi (wajib, mis: 'Sudah hitung ulang, ternyata sesuai')"
                className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
            />

            {preview?.isMatch &&
                entry.items.map((item) => (
                    <ItemDispositionRow
                        key={item.id}
                        item={item}
                        bins={bins}
                        value={itemDecisions[item.id]}
                        onChange={(v) => setItemDecisions((prev) => ({ ...prev, [item.id]: v }))}
                    />
                ))}

            <Button
                size="sm"
                variant="outline"
                disabled={!preview || !preview.isMatch || !note.trim() || !allDecisionsFilled || isSubmitting}
                onClick={() =>
                    onSubmit(
                        {
                            orderId: entry.orderId,
                            shipmentId: entry.shipmentId,
                            actualWeightKg: weightNum,
                            actualQty: qtyNum,
                            items: entry.items.map((item) => ({
                                returnItemId: item.id,
                                actionType: itemDecisions[item.id].actionType,
                                destinationBinId: itemDecisions[item.id].destinationBinId,
                                merchantDispatchTrackingNumber: itemDecisions[item.id].merchantDispatchTrackingNumber || null,
                            })),
                        },
                        note
                    )
                }
            >
                {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Coba Selesaikan'}
            </Button>
            {preview && !preview.isMatch && (
                <p className="text-[10px] text-rose-600">Masih belum sesuai — tidak bisa diselesaikan dulu.</p>
            )}
        </div>
    );
}
