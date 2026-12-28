'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { AlertCircle, CheckCircle2, FileText, PackageCheck } from 'lucide-react';
import type { ReadyScOrder, ScChecklistManifest, ScDiscrepancyOrder, WarehouseManifestView } from '@/types/views';
import type { PicOption } from '@/lib/pic';
import { useUrlTab } from '@/lib/use-url-tab';
import { ScHandoverTab } from '@/components/warehouse-handover/sc-handover-tab';
import { ScChecklistTab } from '@/components/warehouse-handover/sc-checklist-tab';
import { ScDiscrepancyTab } from '@/components/warehouse-handover/sc-discrepancy-tab';
import { ScHistoryTab } from '@/components/warehouse-handover/sc-history-tab';

export interface QcScHandoverViewProps {
  readyOrders: ReadyScOrder[];
  manifests: WarehouseManifestView[];
  /** Yang boleh dipilih user ini sebagai penerima. */
  receivers: { id: string; name: string }[];
  /** Pilihan PIC In. */
  pics: PicOption[];
  checklists: ScChecklistManifest[];
  discrepancies: ScDiscrepancyOrder[];
  currentUserId: string | null;
}

/** Jalur QC → Stock Control di /qc-handover. */
export function QcScHandoverView({
  readyOrders,
  manifests,
  receivers,
  pics,
  checklists,
  discrepancies,
  currentUserId,
}: QcScHandoverViewProps) {
  const router = useRouter();
  const [tab, setTab] = useUrlTab('sc', ['READY', 'VALIDATE', 'DISCREPANCY', 'HISTORY'], 'READY');
  const refresh = () => router.refresh();

  const tabs = [
    { key: 'READY', label: 'Serahkan ke SC', count: readyOrders.length, icon: PackageCheck },
    { key: 'VALIDATE', label: 'Checklist SC', count: checklists.length, icon: CheckCircle2 },
    { key: 'DISCREPANCY', label: 'Selisih', count: discrepancies.length, icon: AlertCircle },
    { key: 'HISTORY', label: 'Riwayat', count: null, icon: FileText },
  ] as const;

  return (
    <div className="px-6 pt-4 pb-6 space-y-4 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
        {tabs.map(({ key, label, count, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={clsx(
              'inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors -mb-px',
              tab === key ? 'border-[#0A66C2] text-[#0A66C2]' : 'border-transparent text-slate-500 hover:text-slate-800'
            )}
          >
            <Icon className="w-4 h-4" />
            {count === null ? label : `${label} (${count})`}
          </button>
        ))}
      </div>

      {tab === 'READY' ? (
        <ScHandoverTab entries={readyOrders} receivers={receivers} onDone={refresh} />
      ) : tab === 'VALIDATE' ? (
        <ScChecklistTab manifests={checklists} pics={pics} currentUserId={currentUserId} onDone={refresh} />
      ) : tab === 'DISCREPANCY' ? (
        <ScDiscrepancyTab discrepancies={discrepancies} pics={pics} currentUserId={currentUserId} onDone={refresh} />
      ) : (
        <ScHistoryTab manifests={manifests} pendingIds={new Set(checklists.map((c) => c.id))} />
      )}
    </div>
  );
}
