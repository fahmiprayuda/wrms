'use client';

import React, { useId } from 'react';
import { clsx } from 'clsx';
import type { PicOption } from '@/lib/pic';

/** Pilihan petugas yang memegang barangnya. Default-nya akun yang login, diatur oleh pemanggil (Issue #121). */
export function PicSelect({ label, options, value, onChange, className }: {
  label: string;
  options: PicOption[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const id = useId();
  return (
    <span className="inline-flex items-center gap-2 text-xs">
      <label htmlFor={id} className="font-semibold text-slate-700 whitespace-nowrap">{label}</label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={clsx('h-9 px-3 rounded-md border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]', className)}
      >
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </span>
  );
}
