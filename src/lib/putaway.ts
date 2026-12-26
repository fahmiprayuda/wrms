/** Aturan putaway barang yang sudah diterima Stock Control (Issue #67). Murni, aman di client. */
import { z } from 'zod';

export const putawaySchema = z.object({
    items: z
        .array(
            z.object({
                returnItemId: z.string().min(1, 'ID barang wajib diisi.'),
                destinationBinId: z.string().min(1, 'Bin tujuan wajib dipilih.'),
            })
        )
        .min(1, 'Pilih minimal satu barang.')
        .max(200, 'Maksimal 200 barang sekali simpan.')
        .refine((l) => new Set(l.map((i) => i.returnItemId)).size === l.length, 'Ada barang yang terpilih dua kali.'),
});

export interface PutawayState {
    packingStatus: string;
    outboundReleasedAt: Date | null;
    currentBin: { binType: string } | null;
    dispositionActions: { executedAt: Date }[];
    /** Hasil QC terbaru beserta kedatangan yang diperiksa. */
    inspectionRecords: { shipment: { warehouseReceivedAt: Date | null } | null }[];
    returnOrder: { warehouseReceivedAt: Date | null };
    /** Tiket QC ulang aktif: barang disimpan lewat tiketnya. */
    activeReQc: boolean;
    /** Sedang diinvestigasi atau dinyatakan hilang. */
    blocked: boolean;
}

/** Sudah diterima SC, tetapi belum ditaruh di rak. */
export function isWaitingPutaway(item: PutawayState): boolean {
    if (item.packingStatus !== 'NOT_APPLICABLE' || item.outboundReleasedAt || item.activeReQc || item.blocked) return false;

    const shipment = item.inspectionRecords[0]?.shipment;
    const receivedAt = shipment ? shipment.warehouseReceivedAt : item.returnOrder.warehouseReceivedAt;
    if (!receivedAt) return false;

    const onRack = item.currentBin !== null && item.currentBin.binType !== 'INBOUND_STAGING';
    // Barang di rak bisa kembali ke QC lewat kedatangan susulan, lalu diterima SC lagi.
    const lastAction = item.dispositionActions[0];
    return !onRack || (lastAction !== undefined && receivedAt > lastAction.executedAt);
}

export interface BinSpace {
    id: string;
    binType: string;
    capacity: number;
    currentOccupancy: number;
}

/** Bin per barang sesuai tipe storage-nya, diisi berurutan sampai penuh. '' berarti dipilih manual. */
export function suggestBins(
    items: { id: string; quantity: number; binType: string | null }[],
    bins: BinSpace[]
): Record<string, string> {
    const free = new Map(bins.map((b) => [b.id, b.capacity - b.currentOccupancy]));
    const result: Record<string, string> = {};
    for (const item of items) {
        const bin = bins.find((b) => b.binType === item.binType && free.get(b.id)! >= item.quantity);
        if (bin) free.set(bin.id, free.get(bin.id)! - item.quantity);
        result[item.id] = bin?.id ?? '';
    }
    return result;
}
