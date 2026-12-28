'use client';

import React, { useState } from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import {
    AlertTriangle,
    CheckCircle2,
    AlertCircle,
    Loader2,
    ChevronDown,
    ChevronRight,
    UserX,
    ShieldAlert,
} from 'lucide-react';
import { PageLink } from '@/components/ui/action-gate';
import { Button } from '@/components/ui/button';
import { INCOMPLETE_ITEM_LABEL } from '@/lib/item-completion';
import {
    INVESTIGATION_SOURCE_LABELS,
    SCANNED_RECEIPT_ACTIONS,
    STAGE_LABELS,
    canPerformInvestigationAction,
    type CustodyStage,
    type InvestigationAction,
    type InvestigationSource,
} from '@/lib/investigation';
import { qtyText, type QtyWithPcs } from '@/lib/units';

export interface InvestigationTimelineRow {
    id: string;
    action: string;
    label: string;
    performedAt: string | Date;
    performedByName: string | null;
    receiveMethod: 'SCAN' | 'MANUAL' | null;
    detail: string | null;
}

export interface InvestigationRow {
    id: string;
    status: 'OPEN' | 'PENDING_BAC' | 'RESOLVED' | 'CLOSED_LOST';
    rootCause: 'MISSED_HANDOVER' | 'QC_INPUT_ERROR' | 'NOT_FOUND' | null;
    openedAt: string | Date;
    packerNotes: string;
    resolutionNotes: string | null;
    bacNumber: string | null;
    bacRecordedAt: string | Date | null;
    source: InvestigationSource;
    rmaNumber: string;
    trackingNumber: string;
    /** Null bila data barang RMA-nya belum dilengkapi. */
    item: (QtyWithPcs & { sku: string; productName: string }) | null;
    shipment: { shipmentSeq: number; shipmentType: string } | null;
    packerManifest: { id: string; manifestNumber: string; receivedByPackerName: string | null } | null;
    openedBy: { id: string; name: string };
    bacRecordedBy: { id: string; name: string } | null;
    responsibleUser: { id: string; name: string } | null;
    responsibleStage: string | null;
    timeline: InvestigationTimelineRow[];
    responsible: {
        userId: string | null;
        userName: string | null;
        stage: CustodyStage | null;
        receivedAt: string | Date | null;
        lacksScanEvidence: boolean;
        incompleteChain: boolean;
    };
}

interface QcInvestigationTabProps {
    active: InvestigationRow[];
    closed: InvestigationRow[];
    currentRole: string | null;
}

type Filter = 'OPEN' | 'PENDING_BAC' | 'CLOSED';

const REPORTED_BY: Record<InvestigationSource, string> = {
    PACKER: 'Dikembalikan Packer',
    QC: 'Dilaporkan QC',
    PICKING: 'Dilaporkan Stock Control',
    RE_QC: 'Dilaporkan QC',
};

/** Tempat men-scan barang yang ketemu. Kasus dari Packer tidak butuh bukti scan. */
const FOUND_AT: Record<InvestigationSource, { href: string; page: string } | null> = {
    PACKER: null,
    QC: { href: '/inspection', page: 'QC & Inspection' },
    PICKING: { href: '/sc-tickets', page: 'Antrean Tiket SC' },
    RE_QC: { href: '/inspection', page: 'QC & Inspection' },
};

const ROOT_CAUSE_LABELS: Record<string, string> = {
    MISSED_HANDOVER: 'Fisik ketinggalan di meja QC',
    QC_INPUT_ERROR: 'QC salah input Action',
    NOT_FOUND: 'Fisik tidak ditemukan',
};

function fmt(value: string | Date | null | undefined) {
    if (!value) return '—';
    return new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function ageLabel(value: string | Date) {
    const hours = Math.floor((Date.now() - new Date(value).getTime()) / 3_600_000);
    if (hours < 1) return '< 1 jam';
    if (hours < 24) return `${hours} jam`;
    return `${Math.floor(hours / 24)} hari`;
}

export function QcInvestigationTab({ active, closed, currentRole }: QcInvestigationTabProps) {
    const router = useRouter();
    const [filter, setFilter] = useUrlTab<Filter>('case', ['OPEN', 'PENDING_BAC', 'CLOSED'], 'OPEN');
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [bac, setBac] = useState<Record<string, string>>({});
    const [busyId, setBusyId] = useState<string | null>(null);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const open = active.filter((i) => i.status === 'OPEN');
    const pendingBac = active.filter((i) => i.status === 'PENDING_BAC');
    const list = filter === 'OPEN' ? open : filter === 'PENDING_BAC' ? pendingBac : closed;

    const canBac = canPerformInvestigationAction(currentRole, 'RECORD_BAC');

    function toggle(id: string) {
        setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    async function run(inv: InvestigationRow, action: Exclude<InvestigationAction, 'COMPLETE_REQC'>) {
        setBusyId(inv.id);
        setMessage(null);
        try {
            const res = await fetch('/api/investigations', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    investigationId: inv.id,
                    action,
                    notes: notes[inv.id]?.trim() || undefined,
                    bacNumber: action === 'RECORD_BAC' ? bac[inv.id]?.trim() : undefined,
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal memproses investigasi');
            setMessage({ type: 'success', text: json.message });
            setNotes((prev) => ({ ...prev, [inv.id]: '' }));
            router.refresh();
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setBusyId(null);
        }
    }

    const filters: Array<{ key: Filter; label: string; count: number }> = [
        { key: 'OPEN', label: 'Terbuka', count: open.length },
        { key: 'PENDING_BAC', label: 'Menunggu BAC', count: pendingBac.length },
        { key: 'CLOSED', label: 'Selesai', count: closed.length },
    ];

    return (
        <div className="space-y-4">
            <p className="text-xs text-slate-500">
                Barang yang ditolak Packer karena fisiknya tidak diterima, paket yang tidak ditemukan QC, dan barang yang
                tidak ada di rak saat diambil untuk QC ulang. Selama investigasi, barangnya <strong>tidak bisa diproses</strong>.
                Penanggung jawab adalah petugas terakhir yang memegang barang.
            </p>

            <div className="inline-flex p-1 rounded-lg bg-slate-100 border border-slate-200 gap-1">
                {filters.map((f) => (
                    <button
                        key={f.key}
                        type="button"
                        onClick={() => setFilter(f.key)}
                        className={clsx(
                            'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors',
                            filter === f.key ? 'bg-white text-[#0A66C2] shadow-xs' : 'text-slate-500 hover:text-slate-800'
                        )}
                    >
                        {f.label} <span className="font-mono text-[10px] ml-1">{f.count}</span>
                    </button>
                ))}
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

            {list.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">Tidak ada investigasi pada kategori ini.</p>
            ) : (
                list.map((inv) => {
                    const isOpen = expanded.has(inv.id);
                    const busy = busyId === inv.id;
                    const isActive = inv.status === 'OPEN' || inv.status === 'PENDING_BAC';
                    const awaitingReQc = inv.status === 'OPEN' && inv.rootCause === 'QC_INPUT_ERROR';
                    const notesValue = notes[inv.id] ?? '';
                    const foundAt = FOUND_AT[inv.source];
                    const canResolve = canPerformInvestigationAction(currentRole, 'FOUND_AT_QC', inv.source);

                    return (
                        <div key={inv.id} className="border border-slate-200 rounded-md bg-white overflow-hidden">
                            <div className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5 bg-slate-50 border-b border-slate-200">
                                <div className="text-xs space-y-0.5">
                                    <div>
                                        <span className="font-mono font-bold text-slate-800">{inv.rmaNumber}</span>
                                        <span className="text-slate-500">
                                            {' '}· {inv.item ? `${inv.item.productName} (${inv.item.sku}) · ${qtyText(inv.item)}` : INCOMPLETE_ITEM_LABEL}
                                            {foundAt && <> · AWB <span className="font-mono">{inv.trackingNumber}</span></>}
                                            {inv.shipment && inv.shipment.shipmentSeq > 1 && ` · kedatangan #${inv.shipment.shipmentSeq}`}
                                        </span>
                                    </div>
                                    <div className="text-slate-500">
                                        {REPORTED_BY[inv.source]} oleh <strong>{inv.openedBy.name}</strong>
                                        {inv.packerManifest ? ` dari manifest ${inv.packerManifest.manifestNumber}` : ''} ·{' '}
                                        {fmt(inv.openedAt)} · umur {ageLabel(inv.openedAt)}
                                    </div>
                                    <div className="text-slate-700">
                                        {foundAt ? 'Catatan' : 'Alasan Packer'}: <em>{inv.packerNotes}</em>
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white text-slate-700 border border-slate-300">
                                        {INVESTIGATION_SOURCE_LABELS[inv.source]}
                                    </span>
                                    {inv.rootCause && (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                            {ROOT_CAUSE_LABELS[inv.rootCause]}
                                        </span>
                                    )}
                                    <span
                                        className={clsx(
                                            'text-[11px] font-semibold px-2 py-0.5 rounded border',
                                            inv.status === 'OPEN' && 'bg-amber-50 text-amber-700 border-amber-200',
                                            inv.status === 'PENDING_BAC' && 'bg-rose-50 text-rose-700 border-rose-200',
                                            inv.status === 'RESOLVED' && 'bg-emerald-50 text-emerald-700 border-emerald-200',
                                            inv.status === 'CLOSED_LOST' && 'bg-slate-100 text-slate-700 border-slate-300'
                                        )}
                                    >
                                        {inv.status === 'OPEN' && 'Terbuka'}
                                        {inv.status === 'PENDING_BAC' && 'Menunggu BAC'}
                                        {inv.status === 'RESOLVED' && 'Selesai'}
                                        {inv.status === 'CLOSED_LOST' && 'Hilang (BAC)'}
                                    </span>
                                </div>
                            </div>

                            {/* Penanggung jawab */}
                            <div className="px-3 py-2 text-xs border-b border-slate-100 flex flex-wrap items-center gap-2">
                                <UserX className="w-3.5 h-3.5 text-slate-400" />
                                <span className="text-slate-500">Penanggung jawab:</span>
                                {inv.responsibleUser || inv.responsible.userName ? (
                                    <strong className="text-slate-800">
                                        {inv.responsibleUser?.name || inv.responsible.userName}
                                    </strong>
                                ) : (
                                    <strong className="text-slate-800">Belum dapat ditentukan</strong>
                                )}
                                {inv.responsible.stage && (
                                    <span className="text-slate-500">
                                        · {STAGE_LABELS[inv.responsible.stage]} · {fmt(inv.responsible.receivedAt)}
                                    </span>
                                )}
                                {inv.responsible.lacksScanEvidence && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                        <ShieldAlert className="w-3 h-3" /> tanpa bukti scan fisik
                                    </span>
                                )}
                                {inv.responsible.incompleteChain && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                                        <AlertTriangle className="w-3 h-3" /> rantai serah terima tidak lengkap
                                    </span>
                                )}
                            </div>

                            {/* Timeline */}
                            <button
                                type="button"
                                onClick={() => toggle(inv.id)}
                                className="w-full flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                            >
                                {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                                Jejak serah terima ({inv.timeline.length})
                            </button>
                            {isOpen && (
                                <ol className="px-4 pb-3 space-y-1.5 text-xs border-b border-slate-100">
                                    {inv.timeline.length === 0 && <li className="text-slate-500">Belum ada jejak tercatat.</li>}
                                    {inv.timeline.map((t) => (
                                        <li key={t.id} className="flex flex-wrap items-baseline gap-x-2">
                                            <span className="font-mono text-[10px] text-slate-400">{fmt(t.performedAt)}</span>
                                            <span className="text-slate-800">{t.label}</span>
                                            <span className="text-slate-500">oleh {t.performedByName || '—'}</span>
                                            {SCANNED_RECEIPT_ACTIONS.includes(t.action) && (
                                                <span
                                                    className={clsx(
                                                        'text-[10px] font-semibold px-1.5 py-0.5 rounded border',
                                                        t.receiveMethod === 'SCAN'
                                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                            : 'bg-amber-50 text-amber-700 border-amber-200'
                                                    )}
                                                >
                                                    {t.receiveMethod === 'SCAN'
                                                        ? 'SCAN'
                                                        : t.receiveMethod === 'MANUAL'
                                                            ? 'MANUAL — tanpa bukti scan'
                                                            : 'metode tidak tercatat'}
                                                </span>
                                            )}
                                            {t.detail && <span className="text-slate-400">· {t.detail}</span>}
                                        </li>
                                    ))}
                                </ol>
                            )}

                            {/* Aksi */}
                            <div className="px-3 py-3 space-y-2">
                                {!isActive && (
                                    <div className="text-xs text-slate-600 space-y-0.5">
                                        {inv.status === 'CLOSED_LOST' && (
                                            <p>
                                                Ditutup sebagai barang hilang · BAC <strong className="font-mono">{inv.bacNumber}</strong>
                                                {inv.bacRecordedBy ? ` · dicatat ${inv.bacRecordedBy.name}` : ''} · {fmt(inv.bacRecordedAt)}
                                            </p>
                                        )}
                                        {inv.resolutionNotes && <p>Catatan: {inv.resolutionNotes}</p>}
                                    </div>
                                )}

                                {awaitingReQc && (
                                    <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded bg-blue-50 border border-blue-200 text-xs text-blue-800">
                                        <span>Menunggu revisi data QC. Edit hasil QC barang ini; investigasi tertutup otomatis setelah disimpan.</span>
                                        <PageLink
                                            href={`/qc-results?q=${encodeURIComponent(inv.rmaNumber)}`}
                                            className="font-semibold underline"
                                        >
                                            Edit di QC Result
                                        </PageLink>
                                    </div>
                                )}

                                {isActive && !canResolve && (
                                    <p className="text-[11px] text-amber-700">Peran Anda tidak diizinkan menyelesaikan investigasi.</p>
                                )}

                                {isActive && canResolve && (
                                    <>
                                        <input
                                            value={notesValue}
                                            onChange={(e) => setNotes((prev) => ({ ...prev, [inv.id]: e.target.value }))}
                                            placeholder={
                                                foundAt
                                                    ? 'Catatan pencarian, atau alasan barcode rusak (min. 5 karakter)'
                                                    : inv.status === 'OPEN'
                                                    ? 'Catatan investigasi (wajib untuk "Tidak ditemukan", min. 5 karakter)'
                                                    : 'Catatan (opsional)'
                                            }
                                            className="w-full px-3 py-1.5 rounded-md border border-slate-300 text-xs"
                                        />
                                        {foundAt && (
                                            <p className="text-xs text-slate-600">
                                                Kalau ketemu, scan paketnya di{' '}
                                                <Link href={foundAt.href} className="font-semibold text-[#0A66C2] underline">{foundAt.page}</Link>.
                                                Tombol di bawah hanya untuk barcode rusak.
                                            </p>
                                        )}
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Button
                                                size="sm"
                                                variant={foundAt ? 'outline' : 'primary'}
                                                disabled={busy || (foundAt !== null && notesValue.trim().length < 5)}
                                                onClick={() => run(inv, 'FOUND_AT_QC')}
                                            >
                                                {busy ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : foundAt ? (
                                                    'Ketemu — barcode rusak'
                                                ) : (
                                                    'Ketemu — fisik di meja QC'
                                                )}
                                            </Button>
                                            {!awaitingReQc && !foundAt && (
                                                <Button size="sm" variant="outline" disabled={busy} onClick={() => run(inv, 'REQUEST_REQC')}>
                                                    Salah input Action — revisi QC
                                                </Button>
                                            )}
                                            {inv.status === 'OPEN' && (
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    disabled={busy || notesValue.trim().length < 5}
                                                    onClick={() => run(inv, 'NOT_FOUND')}
                                                >
                                                    Fisik tidak ditemukan
                                                </Button>
                                            )}
                                        </div>
                                    </>
                                )}

                                {inv.status === 'PENDING_BAC' && (
                                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                                        {canBac ? (
                                            <>
                                                <input
                                                    value={bac[inv.id] ?? ''}
                                                    onChange={(e) => setBac((prev) => ({ ...prev, [inv.id]: e.target.value }))}
                                                    placeholder="Nomor BAC"
                                                    className="px-3 py-1.5 rounded-md border border-slate-300 text-xs w-56 font-mono"
                                                />
                                                <Button
                                                    size="sm"
                                                    disabled={busy || (bac[inv.id]?.trim().length ?? 0) < 3}
                                                    onClick={() => run(inv, 'RECORD_BAC')}
                                                >
                                                    Catat BAC &amp; tutup (hilang)
                                                </Button>
                                                <span className="text-[11px] text-slate-500">
                                                    BAC diurus pihak lain; sistem hanya menyimpan nomornya sebagai bukti.
                                                </span>
                                            </>
                                        ) : (
                                            <span className="text-[11px] text-amber-700">
                                                Hanya Warehouse Lead atau Super Admin yang dapat mencatat nomor BAC.
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })
            )}
        </div>
    );
}
