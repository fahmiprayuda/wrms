'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import { useCanPerform } from '@/components/ui/action-gate';
import { Button } from '@/components/ui/button';
import { OriginTag } from '@/components/ui/origin-tag';
import { PicSelect } from '@/components/ui/pic-select';
import { ReQcTag } from '@/components/warehouse-handover/re-qc-tag';
import { ScNote } from '@/components/warehouse-handover/sc-note';
import { deniedMessage } from '@/lib/permissions';
import type { PicOption } from '@/lib/pic';
import { formatKg } from '@/lib/surat-jalan';
import { MAX_WEIGHT_KG } from '@/constants/koli';
import { OWN_MANIFEST_MESSAGE } from '@/lib/sc-checklist';
import type { ScDiscrepancyOrder } from '@/types/views';
import { qtyText } from '@/lib/units';

const inputClass =
    'h-9 px-3 rounded border border-slate-300 bg-white text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]';

function DiscrepancyCard({
    order,
    pics,
    currentUserId,
    lockedReason,
    onResolved,
}: {
    order: ScDiscrepancyOrder;
    pics: PicOption[];
    currentUserId: string | null;
    /** Alasan user ini tidak boleh menyelesaikannya. */
    lockedReason: string | null;
    onResolved: (message: string) => void;
}) {
    const [qty, setQty] = useState('');
    const [pcs, setPcs] = useState('');
    const [weight, setWeight] = useState('');
    const [note, setNote] = useState('');
    const [picId, setPicId] = useState(currentUserId ?? '');
    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitting(true);
        setError('');
        try {
            const res = await fetch('/api/warehouse-handover/resolve-discrepancy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    returnItemId: order.returnItemId,
                    countedQty: Number(qty),
                    ...(order.physicalPcs !== null ? { countedPcs: Number(pcs) } : {}),
                    ...(weight ? { reweighedKg: Number(weight) } : {}),
                    note,
                    picId: picId || undefined,
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal menyelesaikan selisih.');
            onResolved(json.message);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <form onSubmit={submit} className="bg-white rounded-lg border border-rose-200 p-4 space-y-3 text-xs">
            <div className="space-y-1">
                <p className="font-mono font-bold text-slate-900">{order.rmaNumber}{order.isReQc && <ReQcTag />}</p>
                <OriginTag origin={order.origin} />
                <p className="text-rose-800">{order.discrepancyNotes}</p>
                <ScNote note={order.scNotes} />
                <ul className="text-slate-700">
                    {order.items.map((i) => (
                        <li key={i.id}>
                            {i.productName} · {qtyText(i)} · {i.storage ?? 'tanpa storage'}
                        </li>
                    ))}
                </ul>
                <p className="text-slate-600">
                    Berat serah terima {formatKg(order.weightKg)}
                    {order.reweighedKg != null && ` · timbang ulang ${formatKg(order.reweighedKg)} (dipakai)`}
                </p>
            </div>
            {lockedReason ? (
                <p role="note" className="px-3 py-2 rounded-md border bg-amber-50 border-amber-200 text-amber-900">{lockedReason}</p>
            ) : (
                <div className="flex flex-wrap items-center gap-2">
                    <input
                        required
                        type="number"
                        min={0}
                        step={1}
                        aria-label="Qty fisik"
                        placeholder={`Qty fisik (data ${order.quantity})`}
                        value={qty}
                        onChange={(e) => setQty(e.target.value)}
                        className={clsx(inputClass, 'w-40')}
                    />
                    {order.physicalPcs !== null && (
                        <input
                            required
                            type="number"
                            min={0}
                            step={1}
                            aria-label="Isi fisik (pcs)"
                            placeholder={`Isi pcs (data ${order.physicalPcs})`}
                            value={pcs}
                            onChange={(e) => setPcs(e.target.value)}
                            className={clsx(inputClass, 'w-44')}
                        />
                    )}
                    <input
                        type="number"
                        min={0.001}
                        max={MAX_WEIGHT_KG}
                        step={0.001}
                        aria-label="Koreksi berat (kg), opsional"
                        placeholder="Koreksi berat kg (opsional)"
                        value={weight}
                        onChange={(e) => setWeight(e.target.value)}
                        className={clsx(inputClass, 'w-48')}
                    />
                    <input
                        required
                        maxLength={500}
                        aria-label="Catatan penyelesaian"
                        placeholder="Catatan penyelesaian"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className={clsx(inputClass, 'flex-1 min-w-48')}
                    />
                    <PicSelect
                        label="PIC In"
                        options={pics.filter((p) => !order.handedOverByIds.includes(p.id))}
                        value={picId}
                        onChange={setPicId}
                    />
                    <Button type="submit" isLoading={submitting} disabled={!note.trim()}>Selesaikan</Button>
                </div>
            )}
            {error && <p role="alert" className="font-medium text-rose-700">{error}</p>}
        </form>
    );
}

export function ScDiscrepancyTab({
    discrepancies,
    pics,
    currentUserId,
    onDone,
}: {
    discrepancies: ScDiscrepancyOrder[];
    /** Pilihan PIC In. */
    pics: PicOption[];
    currentUserId: string | null;
    onDone: () => void;
}) {
    const [message, setMessage] = useState('');
    const canAct = useCanPerform('SC_CHECKLIST');
    const lockedReason = (order: ScDiscrepancyOrder) => {
        if (!canAct) return deniedMessage('SC_CHECKLIST');
        return currentUserId !== null && order.handedOverByIds.includes(currentUserId) ? OWN_MANIFEST_MESSAGE : null;
    };
    return (
        <div className="space-y-4">
            {message && (
                <p role="status" className="px-3 py-2 rounded-md text-xs border bg-emerald-50 border-emerald-200 text-emerald-800">
                    {message}
                </p>
            )}
            {discrepancies.length === 0 && (
                <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-xs text-slate-500">
                    Tidak ada selisih yang perlu diselesaikan.
                </div>
            )}
            {discrepancies.map((order) => (
                <DiscrepancyCard
                    key={order.returnItemId}
                    order={order}
                    pics={pics}
                    currentUserId={currentUserId}
                    lockedReason={lockedReason(order)}
                    onResolved={(text) => {
                        setMessage(text);
                        onDone();
                    }}
                />
            ))}
        </div>
    );
}
