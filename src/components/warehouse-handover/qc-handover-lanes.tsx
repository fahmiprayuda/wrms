'use client';

import type { ReadyScOrder, ScChecklistManifest, ScDiscrepancyOrder, WarehouseManifestView } from '@/types/views';
import { canReturnFromQc } from '@/lib/rl-instruction';
import React from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import { clsx } from 'clsx';
import { Scale, PackageCheck, RotateCcw, SearchX } from 'lucide-react';
import { ReQcReturnView, type ReQcReturnTicket } from '@/components/warehouse-handover/re-qc-return-view';
import { QcScHandoverView } from '@/components/warehouse-handover/qc-handover-client-view';
import {
    QcPackerHandoverView,
    type QcPackerManifest,
} from '@/components/warehouse-handover/qc-packer-handover-view';
import { QcInvestigationTab, type InvestigationRow } from '@/components/warehouse-handover/qc-investigation-tab';

interface StaffOption {
    id: string;
    name: string;
    email: string;
    role: string;
}

interface QcHandoverLanesProps {
    // Jalur QC -> Stock Control
    initialReadyOrders: ReadyScOrder[];
    initialManifests: WarehouseManifestView[];
    staff: StaffOption[];
    checklists: ScChecklistManifest[];
    initialDiscrepancies?: ScDiscrepancyOrder[];
    // Jalur QC -> Packer
    packerPendingItems: React.ComponentProps<typeof QcPackerHandoverView>['pendingItems'];
    packerStaff: StaffOption[];
    packerWaitingManifests: QcPackerManifest[];
    packerHistoryManifests: QcPackerManifest[];
    investigationsActive: InvestigationRow[];
    investigationsClosed: InvestigationRow[];
    currentRole: string | null;
    reQcTickets: ReQcReturnTicket[];
}

type Lane = 'SC' | 'PACKER' | 'REQC' | 'INVESTIGATION';

/**
 * /qc-handover memuat jalur serah terima dari QC dan barang yang fisiknya sedang dicari:
 *  - QC -> Stock Control : barang non-ship-out (timbang + manifest + checklist SC).
 *  - QC -> Packer        : barang ship-out (Return to MP / Customer), manifest + validasi Packer di /packer.
 *  - Investigasi         : ditolak Packer, atau tidak ditemukan QC sebelum dinilai.
 */
export function QcHandoverLanes({
    initialReadyOrders,
    initialManifests,
    staff,
    checklists,
    initialDiscrepancies = [],
    packerPendingItems,
    packerStaff,
    packerWaitingManifests,
    packerHistoryManifests,
    investigationsActive,
    investigationsClosed,
    currentRole,
    reQcTickets,
}: QcHandoverLanesProps) {
    const [lane, setLane] = useUrlTab<Lane>('lane', ['SC', 'PACKER', 'REQC', 'INVESTIGATION'], 'SC');

    const lanes: Array<{ key: Lane; label: string; hint: string; icon: React.ComponentType<{ className?: string }> }> = [
        { key: 'SC', label: 'QC → Stock Control', hint: 'Non-ship-out', icon: Scale },
        { key: 'PACKER', label: 'QC → Packer', hint: 'Ship-out', icon: PackageCheck },
        { key: 'REQC', label: `QC Ulang → SC (${reQcTickets.length})`, hint: 'Balik ke storage', icon: RotateCcw },
        { key: 'INVESTIGATION', label: `Investigasi (${investigationsActive.length})`, hint: 'Barang tidak ditemukan', icon: SearchX },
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
                    checklists={checklists}
                    initialDiscrepancies={initialDiscrepancies}
                />
            ) : lane === 'REQC' ? (
                <div className="px-6 pt-6 pb-6 max-w-7xl mx-auto">
                    <ReQcReturnView tickets={reQcTickets} staff={staff} canAct={canReturnFromQc(currentRole)} />
                </div>
            ) : lane === 'INVESTIGATION' ? (
                <div className="px-6 pt-6 pb-6 max-w-7xl mx-auto">
                    <QcInvestigationTab active={investigationsActive} closed={investigationsClosed} currentRole={currentRole} />
                </div>
            ) : (
                <div className="px-6 pt-6 pb-6 max-w-7xl mx-auto">
                    <QcPackerHandoverView
                        pendingItems={packerPendingItems}
                        packerStaff={packerStaff}
                        waitingManifests={packerWaitingManifests}
                        historyManifests={packerHistoryManifests}
                    />
                </div>
            )}
        </div>
    );
}
