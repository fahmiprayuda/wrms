/**
 * Ringkasan manifest serah terima QC -> Packer (murni, tanpa dependensi DB sehingga mudah dites).
 *
 * Catatan data: saat Packer memvalidasi, barang yang TIDAK diterima fisik dilepas dari manifest
 * (packerHandoverManifestId = null). Jadi setelah manifest divalidasi, jumlah barang yang masih
 * tertaut ke manifest = jumlah barang yang benar-benar diterima, dan
 * shortage = totalItems - barang yang masih tertaut.
 */

export type PackerManifestStatus = 'WAITING' | 'CONFIRMED_FULL' | 'CONFIRMED_SHORTAGE';

export interface PackerManifestSummary {
    status: PackerManifestStatus;
    totalItems: number;
    /** Barang diterima fisik (hanya bermakna untuk manifest yang sudah divalidasi). */
    receivedCount: number;
    /** Barang yang tidak diterima Packer dan dikembalikan ke antrean serah terima. */
    shortageCount: number;
}

export function summarizePackerManifest(input: {
    totalItems: number;
    packerConfirmedAt: Date | string | null | undefined;
    /** Jumlah barang yang saat ini masih tertaut ke manifest. */
    attachedItemCount: number;
}): PackerManifestSummary {
    const { totalItems, packerConfirmedAt, attachedItemCount } = input;

    if (!packerConfirmedAt) {
        return { status: 'WAITING', totalItems, receivedCount: 0, shortageCount: 0 };
    }

    const receivedCount = Math.min(attachedItemCount, totalItems);
    const shortageCount = Math.max(0, totalItems - receivedCount);

    return {
        status: shortageCount > 0 ? 'CONFIRMED_SHORTAGE' : 'CONFIRMED_FULL',
        totalItems,
        receivedCount,
        shortageCount,
    };
}
