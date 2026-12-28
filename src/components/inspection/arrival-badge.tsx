import { clsx } from 'clsx';
import { arrivalLabel, type ArrivalRef } from '@/lib/qc-form-name';

const COLORS: Record<string, string> = {
  RE_QC: 'bg-blue-100 text-blue-800 border-blue-200',
  RETURN_FROM_SC: 'bg-purple-100 text-purple-800 border-purple-200',
  RETURN_FROM_MP: 'bg-rose-100 text-rose-800 border-rose-200',
};

/** Tanda paket yang datang lagi atau QC ulang. Kedatangan pertama tidak diberi tanda. */
export function ArrivalBadge({ shipment }: { shipment: ArrivalRef | null }) {
  if (!shipment || shipment.shipmentType === 'MAIN') return null;
  return (
    <span
      className={clsx(
        'px-1.5 py-0.2 rounded text-[10px] font-semibold border',
        COLORS[shipment.shipmentType] ?? 'bg-amber-100 text-amber-800 border-amber-200'
      )}
    >
      {arrivalLabel(shipment)}
    </span>
  );
}
