import React from 'react';
import { clsx } from 'clsx';
import { NEARLY_FULL_PERCENT } from '@/lib/storage';

const barColor = (percent: number) =>
  percent >= NEARLY_FULL_PERCENT ? 'bg-rose-500' : percent >= 50 ? 'bg-amber-500' : 'bg-[#0A66C2]';

/** Bar okupansi storage. */
export function Meter({ percent }: { percent: number }) {
  return (
    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
      <div className={clsx('h-full rounded-full', barColor(percent))} style={{ width: `${Math.min(percent, 100)}%` }} />
    </div>
  );
}
