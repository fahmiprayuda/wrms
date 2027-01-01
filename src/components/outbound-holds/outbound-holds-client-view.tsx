'use client';

import type { OutboundHoldItem } from '@/types/views';
import React, { useState } from 'react';
import { clsx } from 'clsx';
import { AlertTriangle, Loader2, CheckCircle2, RotateCw } from 'lucide-react';
import { ActionNotice, useCanPerform } from '@/components/ui/action-gate';
import { Button } from '@/components/ui/button';
import { OriginTag } from '@/components/ui/origin-tag';
import { originLabel } from '@/lib/package-content';

function agingLabel(holdAt: string | Date | null) {
    if (!holdAt) return '—';
    const ms = Date.now() - new Date(holdAt).getTime();
    const hours = Math.floor(ms / (1000 * 60 * 60));
    if (hours < 1) return 'Baru saja';
    if (hours < 24) return `${hours} jam`;
    return `${Math.floor(hours / 24)} hari`;
}

export function OutboundHoldsClientView({ initialHolds }: { initialHolds: OutboundHoldItem[] }) {
    const canAct = useCanPerform('OUTBOUND');
    const [holds, setHolds] = useState(initialHolds);
    const [resolvingId, setResolvingId] = useState<string | null>(null);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    async function handleResolve(returnItemId: string) {
        setResolvingId(returnItemId);
        setMessage(null);
        try {
            const res = await fetch('/api/outbound-handover/resolve-hold', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ returnItemId }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal reconciliation ulang');

            setMessage({ type: 'success', text: json.message });
            setHolds((prev) => prev.filter((h) => h.id !== returnItemId));
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setResolvingId(null);
        }
    }

    return (
        <div className="p-6 space-y-5 max-w-5xl mx-auto">
            <div>
                <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5 text-rose-600" />
                    Outbound Holds
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                    Barang yang di-HOLD karena belum ada instruksi pengiriman dari tim Reverse Logistic. HOLD lepas sendiri
                    begitu instruksinya dibuat. Tombol di bawah untuk barang yang instruksinya sudah ada tetapi masih HOLD.
                </p>
            </div>

            <ActionNotice action="OUTBOUND" />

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

            {holds.length === 0 ? (
                <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-xs text-slate-400">
                    <CheckCircle2 className="w-6 h-6 mx-auto mb-2 text-emerald-500" />
                    Tidak ada barang yang di-HOLD saat ini. 🎉
                </div>
            ) : (
                <div className="space-y-2">
                    {holds.map((item) => (
                        <div key={item.id} className="bg-white border border-rose-200 rounded-lg p-4 flex items-center justify-between gap-4">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <span
                                        className={clsx(
                                            'text-[10px] font-semibold px-1.5 py-0.5 rounded-full',
                                            item.outboundReconciliationStatus === 'HOLD_UNSCHEDULED'
                                                ? 'bg-amber-50 text-amber-700'
                                                : 'bg-rose-50 text-rose-700'
                                        )}
                                    >
                                        {item.outboundReconciliationStatus}
                                    </span>
                                    <span className="text-xs font-bold text-slate-800">{item.returnOrder?.rmaNumber}</span>
                                    <OriginTag origin={originLabel(item)} />
                                    <span className="text-[10px] text-slate-400">· ditahan {agingLabel(item.outboundHoldAt)}</span>
                                </div>
                                <div className="text-xs text-slate-600 mt-1">{item.productName} ({item.sku})</div>
                                <p className="text-[11px] text-rose-700 mt-1 truncate">{item.outboundHoldReason}</p>
                            </div>
                            <Button
                                size="sm"
                                variant="outline"
                                disabled={!canAct || resolvingId === item.id}
                                onClick={() => handleResolve(item.id)}
                            >
                                {resolvingId === item.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                    <span className="flex items-center gap-1">
                                        <RotateCw className="w-3.5 h-3.5" /> Coba Reconciliation Ulang
                                    </span>
                                )}
                            </Button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
