import { clsx } from 'clsx';
import { pcsGap, pcsText, type QtyWithPcs } from '@/lib/units';

/** Isi barang di bawah angka qty, misalnya "6/12 pcs". Kosong bila isinya tidak dicatat QC (Issue #115). */
export function PcsNote({ item }: { item: QtyWithPcs }) {
  const text = pcsText(item);
  if (!text) return null;
  return (
    <div className={clsx('font-sans text-[11px] font-semibold whitespace-nowrap', pcsGap(item) === 0 ? 'text-slate-600' : 'text-amber-800')}>
      {text}
    </div>
  );
}
