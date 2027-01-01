/** Satu RMA tidak boleh punya dua stok di jenis storage yang sama, walaupun raknya berbeda (Issue #139). Murni, aman di client. */
import { BIN_TYPE_LABELS, isTransitBin } from '@/lib/storage';

interface ClaimingItem {
    id: string;
    arrivalId: string | null;
    mergedIntoId: string | null;
    packingStatus: string;
    outboundReleasedAt: Date | null;
    currentGrade: string | null;
    currentBin: { code: string; binType: string } | null;
    /** Jenis storage dari hasil QC terakhir. Dipakai selama barangnya belum di rak. */
    plannedBinType: string | null;
    /** Sedang di QC untuk QC ulang, jadi storage berikutnya belum diputuskan. */
    atReQc: boolean;
    lost: boolean;
    /** Tujuan tiket Relokasi yang masih berjalan. */
    relocation: { binType: string; ticketNumber: string } | null;
    /** Posisi sekarang, misalnya "Menunggu Putaway". */
    position: string;
}

/** Jenis storage yang sudah dipakai, atau akan dipakai, oleh satu barang. */
export interface StorageClaim {
    itemId: string;
    arrivalId: string | null;
    binType: string;
    /** Terisi bila barangnya sudah ada di rak itu. */
    binCode: string | null;
    position: string;
    /** Tiket Relokasi yang akan memindahkannya ke sana. */
    ticketNumber: string | null;
}

export function storageClaims(item: ClaimingItem): StorageClaim[] {
    if (item.mergedIntoId || item.outboundReleasedAt || item.lost || item.atReQc || item.packingStatus !== 'NOT_APPLICABLE') return [];
    const base = { itemId: item.id, arrivalId: item.arrivalId, position: item.position };
    const onRack = item.currentBin && !isTransitBin(item.currentBin.binType) ? item.currentBin : null;
    const planned = item.currentGrade ? item.plannedBinType : null;
    return [
        ...(onRack ? [{ ...base, binType: onRack.binType, binCode: onRack.code, ticketNumber: null }] : []),
        ...(!onRack && planned ? [{ ...base, binType: planned, binCode: null, ticketNumber: null }] : []),
        ...(item.relocation ? [{ ...base, ...item.relocation, binCode: null }] : []),
    ];
}

/**
 * Barang lain dari RMA yang sama di jenis storage ini, atau null. Yang sudah di rak didahulukan, karena itu yang bisa
 * langsung diminta QC Ulang. Barang dari kedatangan yang sama (data lama berisi beberapa SKU) boleh berbagi storage.
 */
export function sameStorageClaim(
    claims: StorageClaim[],
    binType: string | null | undefined,
    self: { itemIds: (string | undefined)[]; arrivalId: string | null }
): StorageClaim | null {
    const others = claims.filter((c) => c.binType === binType && !self.itemIds.includes(c.itemId) && c.arrivalId !== self.arrivalId);
    return others.find((c) => c.binCode) ?? others[0] ?? null;
}

export function sameStorageProblem(rmaNumber: string, claim: StorageClaim): string {
    const storage = BIN_TYPE_LABELS[claim.binType] ?? claim.binType;
    if (claim.binCode) return `${rmaNumber} sudah ada di ${storage} (rak ${claim.binCode}). Minta QC Ulang supaya disatukan.`;
    const plan = claim.ticketNumber ? `akan dipindah ke ${storage} (${claim.ticketNumber})` : `juga akan disimpan di ${storage}`;
    return `Barang ${rmaNumber} sebelumnya ${plan}, posisinya sekarang: ${claim.position}. Tunggu sampai di rak, lalu minta QC Ulang supaya disatukan.`;
}
