'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import { Scale, PackageCheck } from 'lucide-react';
import { QcScHandoverView } from '@/components/warehouse-handover/qc-handover-client-view';
import {
    QcPackerHandoverView,
    type QcPackerManifest,
} from '@/components/warehouse-handover/qc-packer-handover-view';
import type { InvestigationRow } from '@/components/warehouse-handover/qc-investigation-tab';

interface StaffOption {
    id: string;
    name: string;
    email: string;
    role: string;
}

interface QcHandoverLanesProps {
    // Jalur QC -> Stock Control
    initialReadyOrders: any[];
    initialManifests: any[];
    staff: StaffOption[];
    bins?: any[];
    initialDiscrepancies?: any[];
    // Jalur QC -> Packer
    packerPendingItems: any[];
    packerStaff: StaffOption[];
    packerWaitingManifests: QcPackerManifest[];
    packerHistoryManifests: QcPackerManifest[];
    investigationsActive: InvestigationRow[];
    investigationsClosed: InvestigationRow[];
    currentRole: string | null;
}

type Lane = 'SC' | 'PACKER';

/**
 * /qc-handover memuat 2 jalur serah terima dari QC:
 *  - QC -> Stock Control : barang non-ship-out (timbang + manifest + validasi SC).
 *  - QC -> Packer        : barang ship-out (Return to MP / Customer), manifest + validasi Packer di /packer.
 */
export function QcHandoverLanes({
    initialReadyOrders,
    initialManifests,
    staff,
    bins = [],
    initialDiscrepancies = [],
    packerPendingItems,
    packerStaff,
    packerWaitingManifests,
    packerHistoryManifests,
    investigationsActive,
    investigationsClosed,
    currentRole,
}: QcHandoverLanesProps) {
    const [lane, setLane] = useState<Lane>('SC');

    const lanes: Array<{ key: Lane; label: string; hint: string; icon: React.ComponentType<{ className?: string }> }> = [
        { key: 'SC', label: 'QC → Stock Control', hint: 'Non-ship-out', icon: Scale },
        { key: 'PACKER', label: 'QC → Packer', hint: 'Ship-out', icon: PackageCheck },
    ];

    return (
        <div>
            <div className="px-6 pt-6 max-w-7xl mx-auto">
                <div className="flex items-center gap-2">
                    <h1 className="text-xl font-bold text-slate-900 tracking-tight">QC Handover</h1>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                    Pilih jalur serah terima sesuai keputusan di hasil QC. Ship-out (Return to MP / Customer) lewat Packer,
                    sisanya lewat Stock Control.
                </p>

                <div className="inline-flex mt-4 p-1 rounded-lg bg-slate-100 border border-slate-200 gap-1">
                    {lanes.map((l) => {
                        const Icon = l.icon;
                        const active = lane === l.key;
                        return (
                            <button
                                key={l.key}
                                type="button"
                                onClick={() => setLane(l.key)}
                                className={clsx(
                                    'inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold transition-colors',
                                    active ? 'bg-white text-[#0A66C2] shadow-xs' : 'text-slate-500 hover:text-slate-800'
                                )}
                            >
                                <Icon className="w-3.5 h-3.5" />
                                {l.label}
                                <span className="text-[10px] font-normal text-slate-400">{l.hint}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {lane === 'SC' ? (
                <QcScHandoverView
                    initialReadyOrders={initialReadyOrders}
                    initialManifests={initialManifests}
                    staff={staff}
                    bins={bins}
                    initialDiscrepancies={initialDiscrepancies}
                />
            ) : (
                <div className="px-6 pt-6 pb-6 max-w-7xl mx-auto">
                    <QcPackerHandoverView
                        pendingItems={packerPendingItems}
                        packerStaff={packerStaff}
                        waitingManifests={packerWaitingManifests}
                        historyManifests={packerHistoryManifests}
                        investigationsActive={investigationsActive}
                        investigationsClosed={investigationsClosed}
                        currentRole={currentRole}
                    />
                </div>
            )}
        </div>
    );
}
