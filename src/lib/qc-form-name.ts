/** Nama kedatangan paket dan form QC-nya, sama di detail RMA, QC Result, dan cetakan. Murni, aman di client. */

export interface ArrivalRef {
    shipmentType: string;
    shipmentSeq: number;
    /** Nomor QC ulang per RMA; 0 untuk kedatangan biasa. */
    reQcSeq?: number;
}

/** Putaran QC ulang, bukan paket yang datang dari kurir (Issue #113). */
export const isReQcRound = (shipment: { shipmentType: string } | null | undefined): boolean => shipment?.shipmentType === 'RE_QC';

/** Kedatangan paket yang sebenarnya, tanpa putaran QC ulang. */
export const arrivalsOnly = <T extends { shipmentType: string }>(shipments: T[]): T[] => shipments.filter((s) => !isReQcRound(s));

const REPEAT_LABELS: Record<string, string> = {
    SUPPLEMENTARY: 'Follow-up',
    RETURN_FROM_SC: 'Return from SC',
    RETURN_FROM_MP: 'Return from MP',
    EXCHANGE_REPLACEMENT: 'Exchange',
};

export function arrivalLabel(shipment?: ArrivalRef | null): string {
    if (!shipment) return 'Main';
    if (isReQcRound(shipment)) return `QC Ulang ${shipment.reQcSeq}`;
    const label = REPEAT_LABELS[shipment.shipmentType];
    return label ? `${label} #${shipment.shipmentSeq}` : 'Main';
}

/** QC ulang bernomor sendiri, jadi nomor form kedatangan tidak ikut bergeser. */
export function qcFormName(shipment?: ArrivalRef | null): string {
    return isReQcRound(shipment)
        ? `Form QC ${shipment!.reQcSeq} (QC Ulang)`
        : `Form QC ${shipment?.shipmentSeq ?? 1} (${arrivalLabel(shipment)})`;
}

/** Barang yang dinilai di form ini: barang di tiketnya untuk QC ulang, selain itu barang utama RMA. */
export function itemOfForm<T extends { id: string }>(
    items: T[],
    shipment: { shipmentType: string; rlInstruction?: { returnItemId: string } | null } | null | undefined
): T | undefined {
    return isReQcRound(shipment) ? items.find((i) => i.id === shipment?.rlInstruction?.returnItemId) : items[0];
}

/** Hasil QC terakhir untuk satu form; hasil edit tidak menambah nomor form. `inspectionRecords` urut dari yang terbaru. */
export function recordOfForm<R extends { shipmentId?: string | null }>(
    item: { inspectionRecords?: R[] } | null | undefined,
    shipment?: { id: string; shipmentType: string; shipmentSeq: number } | null
): R | null {
    const records = item?.inspectionRecords ?? [];
    if (!shipment) return records[0] ?? null;
    const own = records.find((r) => r.shipmentId === shipment.id);
    if (own) return own;
    // Data lama: hasil QC pertama dicatat tanpa kedatangannya.
    const isFirst = shipment.shipmentSeq === 1 && !isReQcRound(shipment);
    return (isFirst && records.find((r) => !r.shipmentId)) || null;
}
