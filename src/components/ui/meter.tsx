import React from 'react';
import { clsx } from 'clsx';
import { NEARLY_FULL_PERCENT } from '@/lib/storage';

const barColor = (percent: number) =>
  percent >= NEARLY_FULL_PERCENT ? 'bg-rose-500' : percent >= 50 ? 'bg-amber-500' : 'bg-[#0A66C2]';

/** Bar okupansi storage. */
export function Meter({ percent, trackClass = 'bg-slate-100' }: { percent: number; trackClass?: string }) {
  return (
    <div className={clsx('w-full h-1.5 rounded-full overflow-hidden', trackClass)}>
      <div className={clsx('h-full rounded-full', barColor(percent))} style={{ width: `${Math.min(percent, 100)}%` }} />
    </div>
  );
}
