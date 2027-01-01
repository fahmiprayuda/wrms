'use client';

import React, { useState } from 'react';
import { boxmatesOf, boxOrderOf, type ScBox } from '@/lib/sc-box';

function BoxBadge({ box, rmaNumber }: { box: ScBox; rmaNumber: string }) {
  return (
    <span
      title={`Satu box dengan ${boxmatesOf(box, rmaNumber).join(', ')}`}
      className="px-1.5 py-0.5 rounded border bg-violet-50 text-violet-800 border-violet-200 font-sans text-[10px] font-semibold whitespace-nowrap"
    >
      Box {boxOrderOf(box, rmaNumber)}
    </span>
  );
}

/** Tanda RMA yang masih satu box di Stock Control (Issue #123). */
export function BoxTag({ box, rmaNumber, inline = false }: { box: ScBox | null; rmaNumber: string; inline?: boolean }) {
  if (!box) return null;
  const badge = <BoxBadge box={box} rmaNumber={rmaNumber} />;
  return inline ? <span className="ml-1.5">{badge}</span> : <div className="mt-0.5">{badge}</div>;
}

export interface BoxOption {
  id: string;
  rmaNumber: string;
  /** Keterangan untuk barang dari paket susulan (Issue #139). */
  origin?: string | null;
}

const SOLO = 'SOLO';

/** Isi kolom Box, dengan pilihan untuk mengubahnya. Pilihan baru dirender setelah Ubah ditekan. */
export function BoxCell({ box, rmaNumber, options, disabled = false, onJoin, onLeave }: {
  box: ScBox | null;
  rmaNumber: string;
  /** RMA lain yang bisa disatukan. */
  options: BoxOption[];
  disabled?: boolean;
  onJoin: (id: string) => void;
  onLeave: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const mates = box ? boxmatesOf(box, rmaNumber) : [];
  const choices = options.filter((o) => !mates.includes(o.rmaNumber));
  const canEdit = !disabled && (box !== null || choices.length > 0);

  if (editing && canEdit) {
    return (
      <select
        autoFocus
        aria-label={`Box ${rmaNumber}`}
        value=""
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
        onChange={(e) => {
          setEditing(false);
          if (e.target.value === SOLO) onLeave();
          else onJoin(e.target.value);
        }}
        className="h-8 w-44 px-2 rounded border border-slate-300 bg-white text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
      >
        <option value="" disabled>Pilih...</option>
        {box && <option value={SOLO}>Box sendiri</option>}
        {choices.map((o) => <option key={o.id} value={o.id}>Satu box dengan {o.rmaNumber}{o.origin && ` (${o.origin})`}</option>)}
      </select>
    );
  }

  return (
    <div className="text-xs">
      <div className="flex items-center gap-2">
        {box ? <BoxBadge box={box} rmaNumber={rmaNumber} /> : <span className="text-slate-400">-</span>}
        {canEdit && (
          <button
            type="button"
            aria-label={`Ubah box ${rmaNumber}`}
            onClick={() => setEditing(true)}
            className="font-semibold text-[#0A66C2] hover:underline"
          >
            Ubah
          </button>
        )}
      </div>
      {mates.length > 0 && <div className="mt-0.5 font-mono text-[10px] text-slate-500 max-w-44 break-words">{mates.join(', ')}</div>}
    </div>
  );
}
