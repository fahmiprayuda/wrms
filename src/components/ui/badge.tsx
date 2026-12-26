import React from 'react';
import { clsx } from 'clsx';
import type { RmaStatus, ItemOwnership, InspectionGrade, DispositionType, TradeType } from '@/types/domain';

// TradeType Badge (Istilah Bisnis: TD / TC / CC)
export function TradeTypeBadge({ type, merchantName }: { type: TradeType | string; merchantName?: string | null }) {
  const configs: Record<string, { bg: string; code: string; full: string }> = {
    TD: {
      bg: 'bg-blue-50 border-blue-200 text-[#0A66C2]',
      code: 'TD',
      full: 'Trade Discount (1P)',
    },
    TC: {
      bg: 'bg-sky-50 border-sky-200 text-sky-800',
      code: 'TC',
      full: 'Trade Consignment (FBB)',
    },
    CC: {
      bg: 'bg-slate-100 border-slate-200 text-slate-800',
      code: 'CC',
      full: 'Commission (3P)',
    },
  };

  const current = configs[type] || {
    bg: 'bg-slate-100 border-slate-200 text-slate-700',
    code: type,
    full: type,
  };

  return (
    <div className="inline-flex items-center gap-1.5" title={current.full}>
      <span
        className={clsx(
          'inline-flex items-center px-2 py-0.5 rounded text-xs font-bold border font-mono',
          current.bg
        )}
      >
        {current.code}
      </span>
      {merchantName && (
        <span className="text-xs text-slate-600 truncate max-w-[140px]" title={merchantName}>
          ({merchantName})
        </span>
      )}
    </div>
  );
}

// Status Badge Component
export function StatusBadge({ status }: { status: RmaStatus }) {
  const styles: Record<RmaStatus, { bg: string; dot: string; label: string }> = {
    RECEIVED: {
      bg: 'bg-blue-50 border-blue-200 text-blue-700',
      dot: 'bg-blue-600',
      label: 'Diterima (Inbound)',
    },
    UNBOXED: {
      bg: 'bg-slate-100 border-slate-200 text-slate-700',
      dot: 'bg-slate-500',
      label: 'Dibongkar (Unboxed)',
    },
    UNDER_INSPECTION: {
      bg: 'bg-amber-50 border-amber-200 text-amber-800',
      dot: 'bg-amber-600',
      label: 'Inspeksi QC',
    },
    GRADED: {
      bg: 'bg-indigo-50 border-indigo-200 text-indigo-700',
      dot: 'bg-indigo-600',
      label: 'Sudah di-Grade',
    },
    DISPOSITION_PENDING: {
      bg: 'bg-orange-50 border-orange-200 text-orange-800',
      dot: 'bg-orange-600',
      label: 'Menunggu Disposisi',
    },
    SETTLED: {
      bg: 'bg-emerald-50 border-emerald-200 text-emerald-800',
      dot: 'bg-emerald-600',
      label: 'Selesai (Settled)',
    },
    CANCELLED: {
      bg: 'bg-rose-50 border-rose-200 text-rose-700',
      dot: 'bg-rose-600',
      label: 'Dibatalkan',
    },
  };

  const current = styles[status] || {
    bg: 'bg-slate-100 border-slate-200 text-slate-700',
    dot: 'bg-slate-500',
    label: status,
  };

  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border',
        current.bg
      )}
    >
      <span className={clsx('w-1.5 h-1.5 rounded-full', current.dot)} />
      {current.label}
    </span>
  );
}

// Ownership Badge Component (Legacy compatibility)
export function OwnershipBadge({ type, merchantName }: { type: ItemOwnership | string; merchantName?: string | null }) {
  const configs: Record<string, { bg: string; code: string }> = {
    FIRST_PARTY: {
      bg: 'bg-blue-50 border-blue-200 text-[#0A66C2]',
      code: 'TD (1P)',
    },
    MERCHANT: {
      bg: 'bg-slate-100 border-slate-200 text-slate-700',
      code: 'CC (3P)',
    },
    FBB: {
      bg: 'bg-sky-50 border-sky-200 text-sky-800',
      code: 'TC (FBB)',
    },
  };

  const current = configs[type] || {
    bg: 'bg-slate-100 border-slate-200 text-slate-700',
    code: type,
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      <span
        className={clsx(
          'inline-flex items-center px-2 py-0.5 rounded text-xs font-bold border font-mono',
          current.bg
        )}
      >
        {current.code}
      </span>
      {merchantName && (
        <span className="text-xs text-slate-600 truncate max-w-[140px]" title={merchantName}>
          ({merchantName})
        </span>
      )}
    </div>
  );
}

// Grade Badge Component (A, B, C, D)
export function GradeBadge({ grade }: { grade: InspectionGrade | null | undefined }) {
  if (!grade) {
    return <span className="text-xs text-slate-400 font-mono">— Belum di-QC</span>;
  }

  const configs: Record<InspectionGrade, { bg: string; label: string; desc: string }> = {
    GRADE_A: {
      bg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      label: 'GRADE A',
      desc: 'Mulus / Segel Utuh',
    },
    GRADE_B: {
      bg: 'bg-blue-50 text-blue-800 border-blue-200',
      label: 'GRADE B',
      desc: 'Minor Baret / Dus Penyok',
    },
    GRADE_C: {
      bg: 'bg-amber-50 text-amber-800 border-amber-200',
      label: 'GRADE C',
      desc: 'Kerusakan Signifikan',
    },
    GRADE_D: {
      bg: 'bg-rose-50 text-rose-800 border-rose-200',
      label: 'GRADE D',
      desc: 'Scrap / Reject Total',
    },
  };

  const current = configs[grade];

  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-mono font-bold border',
        current.bg
      )}
      title={current.desc}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {current.label}
    </span>
  );
}

// Disposition Badge Component
export function DispositionBadge({ action }: { action: DispositionType }) {
  const configs: Record<DispositionType, { bg: string; label: string }> = {
    RESTOCK: { bg: 'bg-emerald-50 text-emerald-800 border-emerald-200', label: 'Restock Gudang' },
    CLEARANCE_SALE: { bg: 'bg-blue-50 text-blue-800 border-blue-200', label: 'Bazaar / Clearance' },
    RETURN_TO_MERCHANT: { bg: 'bg-slate-100 text-slate-800 border-slate-200', label: 'Return to Merchant' },
    RETURN_TO_CUSTOMER: { bg: 'bg-cyan-50 text-cyan-800 border-cyan-200', label: 'Return to Customer' },
    QUARANTINE: { bg: 'bg-amber-50 text-amber-800 border-amber-200', label: 'Karantina / Dispute' },
    SCRAP: { bg: 'bg-rose-50 text-rose-800 border-rose-200', label: 'Pemusnahan (Scrap)' },
    STORED: { bg: 'bg-slate-50 text-slate-700 border-slate-200', label: 'Disimpan, menunggu instruksi RL' },
  };

  const current = configs[action] || { bg: 'bg-slate-100 text-slate-700 border-slate-200', label: action };

  return (
    <span className={clsx('inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border', current.bg)}>
      {current.label}
    </span>
  );
}
