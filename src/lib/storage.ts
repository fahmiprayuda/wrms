/** Ringkasan okupansi storage per tipe bin (Issue #51). */
export const BIN_TYPE_LABELS: Record<string, string> = {
    INBOUND_STAGING: 'Inbound Staging',
    QC_AREA: 'QC Area',
    RESTOCK: 'Restock',
    CLEARANCE: 'Clearance',
    QUARANTINE: 'Quarantine',
    SCRAP: 'Scrap',
    MERCHANT_RETURN: 'Merchant Return',
    OUTBOUND_STAGING: 'Outbound Staging',
    NOT_MATCH: 'Notmatch',
    KEEP_LOG: 'Keep Log',
    KEEP_WH: 'Keep WH',
    KEEP_PO: 'Keep PO',
};

export const NEARLY_FULL_PERCENT = 85;

export function occupancyPercent(occupied: number, capacity: number): number {
    return capacity > 0 ? Math.round((occupied / capacity) * 100) : 0;
}

export interface BinOccupancy {
    binType: string;
    capacity: number;
    currentOccupancy: number;
}

export function summarizeByType(bins: BinOccupancy[]) {
    const groups = new Map<string, BinOccupancy[]>();
    for (const bin of bins) groups.set(bin.binType, [...(groups.get(bin.binType) ?? []), bin]);

    return Object.keys(BIN_TYPE_LABELS)
        .filter((type) => groups.has(type))
        .map((type) => {
            const list = groups.get(type)!;
            const occupied = list.reduce((n, b) => n + b.currentOccupancy, 0);
            const capacity = list.reduce((n, b) => n + b.capacity, 0);
            return {
                binType: type,
                label: BIN_TYPE_LABELS[type],
                binCount: list.length,
                occupied,
                capacity,
                percent: occupancyPercent(occupied, capacity),
                nearlyFull: list.filter((b) => occupancyPercent(b.currentOccupancy, b.capacity) >= NEARLY_FULL_PERCENT).length,
            };
        });
}
