'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ClipboardCheck, SearchX } from 'lucide-react';
import { ReportMissingDialog, type MissingReport } from '@/components/inspection/report-missing-button';

/** Perkiraan tinggi menu, untuk menentukan apakah menu dibuka ke atas. */
const MENU_HEIGHT = 88;
const GAP = 4;

const itemStyle =
  'flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none transition-colors';

interface QueueActionMenuProps {
  inspectHref: string;
  inspectLabel: string;
  /** Null bila paketnya sudah dinilai, jadi tidak bisa dilaporkan tidak ditemukan. */
  report: MissingReport | null;
  onReported: (message: string) => void;
}

/** Aksi satu paket di Pending QC Queue (Issue #87). */
export function QueueActionMenu({ inspectHref, inspectLabel, report, onReported }: QueueActionMenuProps) {
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);

  // Posisi menu dihitung saat dibuka, jadi menu ditutup begitu tombolnya bergeser.
  useEffect(() => {
    if (!open) return;
    const close = () => menuRef.current?.hidePopover();
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const placeMenu = (e: React.ToggleEvent<HTMLDivElement>) => {
    const button = buttonRef.current?.getBoundingClientRect();
    if (e.newState !== 'open' || !button) return;
    const { clientWidth, clientHeight } = document.documentElement;
    const openUp = button.bottom + GAP + MENU_HEIGHT > clientHeight;
    Object.assign(e.currentTarget.style, {
      right: `${clientWidth - button.right}px`,
      top: openUp ? 'auto' : `${button.bottom + GAP}px`,
      bottom: openUp ? `${clientHeight - button.top + GAP}px` : 'auto',
    });
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        popoverTarget={menuId}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700 whitespace-nowrap hover:text-[#0A66C2] hover:border-[#0A66C2] transition-colors"
      >
        Action
        <ChevronDown className="w-3 h-3" />
      </button>
      {/* popover tampil di atas halaman, jadi tidak terpotong oleh overflow tabel. */}
      <div
        ref={menuRef}
        id={menuId}
        popover="auto"
        onBeforeToggle={placeMenu}
        onToggle={(e) => setOpen(e.newState === 'open')}
        className="fixed inset-auto m-0 min-w-44 py-1 rounded-md border border-slate-200 bg-white shadow-lg"
      >
        <Link href={inspectHref} className={itemStyle}>
          <ClipboardCheck className="w-3.5 h-3.5 text-[#0A66C2]" />
          {inspectLabel}
        </Link>
        {report && (
          <button
            type="button"
            onClick={() => {
              menuRef.current?.hidePopover();
              setReporting(true);
            }}
            className={itemStyle}
          >
            <SearchX className="w-3.5 h-3.5 text-rose-600" />
            Barang tidak ditemukan
          </button>
        )}
      </div>
      {report && reporting && (
        <ReportMissingDialog {...report} onReported={onReported} onClose={() => setReporting(false)} />
      )}
    </>
  );
}
