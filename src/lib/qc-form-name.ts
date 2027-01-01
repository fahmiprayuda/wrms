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

interface FormItem {
    id: string;
    /** Kedatangan yang membawa barang ini; null untuk kedatangan pertama. */
    arrivalId: string | null;
    inspectionRecords?: { shipmentId?: string | null }[];
}

/** Barang dari kedatangan pertama. Paket susulan yang belum dinilai memakai SKU dan nama produknya. */
export const mainItemOf = <T extends Pick<FormItem, 'arrivalId'>>(items: T[]): T | undefined => items.find((i) => !i.arrivalId) ?? items[0];

/**
 * Barang yang dinilai di form ini, atau undefined bila paket susulannya belum punya barang: barisnya baru dibuat saat
 * hasil QC pertamanya disimpan (Issue #139).
 */
export function itemOfForm<T extends FormItem>(
    items: T[],
    shipment: { id: string; shipmentType: string; rlInstruction?: { returnItemId: string } | null } | null | undefined
): T | undefined {
    if (!shipment) return mainItemOf(items);
    if (isReQcRound(shipment)) return items.find((i) => i.id === shipment.rlInstruction?.returnItemId);
    return (
        items.find((i) => i.arrivalId === shipment.id) ??
        // Data lama: hasil paket susulan tercatat di barang pertama.
        items.find((i) => i.inspectionRecords?.some((r) => r.shipmentId === shipment.id)) ??
        (shipment.shipmentType === 'SUPPLEMENTARY' ? undefined : mainItemOf(items))
    );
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
