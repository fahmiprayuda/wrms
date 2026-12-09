/**
 * Ringkasan manifest serah terima QC -> Packer (murni, tanpa dependensi DB sehingga mudah dites).
 *
 * Penerimaan di sisi Packer bersifat PARSIAL (seperti QC menerima dari Inbound):
 *  - Barang yang sudah diterima fisik   : tetap tertaut ke manifest, `packerReceivedAt` terisi.
 *  - Barang yang belum diproses Packer  : tetap tertaut ke manifest, `packerReceivedAt` null (pending).
 *  - Barang "fisik tidak diterima"      : dikembalikan ke QC => dilepas dari manifest
 *                                         (packerHandoverManifestId = null).
 *
 * Maka: returnedCount = totalItems - barang yang masih tertaut ke manifest.
 * Manifest ditutup (`packerConfirmedAt` terisi) otomatis saat tidak ada lagi barang pending.
 */

export type PackerManifestStatus =
    | 'WAITING' // belum ada satu pun barang yang diproses Packer
    | 'PARTIAL' // sebagian sudah diproses, masih ada yang pending
    | 'CONFIRMED_FULL' // selesai, semua barang diterima
    | 'CONFIRMED_WITH_RETURNS'; // selesai, ada barang yang dikembalikan ke QC

export interface PackerManifestSummary {
    status: PackerManifestStatus;
    totalItems: number;
    /** Barang yang sudah diterima fisik oleh Packer. */
    receivedCount: number;
    /** Barang yang masih menunggu diproses Packer (belum diterima, belum dikembalikan). */
    pendingCount: number;
    /** Barang "fisik tidak diterima" yang dikembalikan ke antrean serah terima QC. */
    returnedCount: number;
}

export function summarizePackerManifest(input: {
    totalItems: number;
    packerConfirmedAt: Date | string | null | undefined;
    /** Jumlah barang yang saat ini masih tertaut ke manifest (diterima + pending). */
    attachedItemCount: number;
    /** Dari barang yang tertaut, berapa yang sudah diterima fisik (packerReceivedAt terisi). */
    receivedAttachedCount: number;
}): PackerManifestSummary {
    const { totalItems, packerConfirmedAt } = input;

    const attached = Math.min(Math.max(0, input.attachedItemCount), totalItems);
    const receivedCount = Math.min(Math.max(0, input.receivedAttachedCount), attached);
    const pendingCount = attached - receivedCount;
    const returnedCount = Math.max(0, totalItems - attached);

    let status: PackerManifestStatus;
    if (packerConfirmedAt) {
        status = returnedCount > 0 ? 'CONFIRMED_WITH_RETURNS' : 'CONFIRMED_FULL';
    } else {
        status = receivedCount === 0 && returnedCount === 0 ? 'WAITING' : 'PARTIAL';
    }

    return { status, totalItems, receivedCount, pendingCount, returnedCount };
}
