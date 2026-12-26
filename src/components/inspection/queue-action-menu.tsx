'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ClipboardCheck, SearchX } from 'lucide-react';
import { ActionMenu, actionMenuItemClass } from '@/components/ui/action-menu';
import { ReportMissingDialog, type MissingReport } from '@/components/inspection/report-missing-button';

interface QueueActionMenuProps {
  inspectHref: string;
  inspectLabel: string;
  /** Null bila paketnya sudah dinilai, jadi tidak bisa dilaporkan tidak ditemukan. */
  report: MissingReport | null;
  onReported: (message: string) => void;
}

/** Aksi satu paket di Pending QC Queue (Issue #87). */
export function QueueActionMenu({ inspectHref, inspectLabel, report, onReported }: QueueActionMenuProps) {
  const [reporting, setReporting] = useState(false);

  return (
    <>
      <ActionMenu trigger={<>Action <ChevronDown className="w-3 h-3" /></>}>
        <Link href={inspectHref} className={actionMenuItemClass}>
          <ClipboardCheck className="w-3.5 h-3.5 text-[#0A66C2]" />
          {inspectLabel}
        </Link>
        {report && (
          <button type="button" onClick={() => setReporting(true)} className={actionMenuItemClass}>
            <SearchX className="w-3.5 h-3.5 text-rose-600" />
            Barang tidak ditemukan
          </button>
        )}
      </ActionMenu>
      {report && reporting && (
        <ReportMissingDialog {...report} onReported={onReported} onClose={() => setReporting(false)} />
      )}
    </>
  );
}
