/** Posisi fisik barang, diturunkan dari tahap prosesnya (Issue #51). */
export const POSITION_STAGES = {
    INBOUND: 'Inbound',
    QC: 'QC',
    WAITING_SC: 'Menunggu SC',
    WAITING_PUTAWAY: 'Menunggu Putaway',
    STORED: 'Tersimpan di rak',
    PACKER: 'Packer',
    OUTBOUND: 'Outbound',
    INVESTIGATION: 'Investigasi',
    LOST: 'Hilang',
} as const;

export type PositionStage = keyof typeof POSITION_STAGES;

export interface PositionInput {
    packingStatus: string;
    reconciliationStatus: string;
    bin: { code: string; binType: string } | null;
    graded: boolean;
    /** Kedatangan yang membawa barang ini sudah diserahkan Inbound ke QC. */
    sentToQc: boolean;
    /** Ditolak QC saat serah terima dan kasusnya masih terbuka di Inbound. */
    rejectedByQc?: boolean;
    /** Sudah diterima SC tetapi belum di rak. */
    waitingPutaway: boolean;
    investigationStatus: string | null;
    reQc: { sentToQcAt: Date | null; qcDoneAt: Date | null; returnedByQc: boolean } | null;
}

export interface ItemPosition {
    stage: PositionStage;
    label: string;
}

const at = (stage: PositionStage, label: string = POSITION_STAGES[stage]): ItemPosition => ({ stage, label });

export function getItemPosition(item: PositionInput): ItemPosition {
    if (item.investigationStatus === 'CLOSED_LOST') return at('LOST');
    if (item.investigationStatus) return at('INVESTIGATION');

    switch (item.packingStatus) {
        case 'HANDED_TO_OUTBOUND':
            return at('OUTBOUND', item.reconciliationStatus.startsWith('HOLD') ? 'Outbound (HOLD)' : 'Outbound');
        case 'PACKED':
            return at('PACKER', 'Packer (sudah dikemas)');
        case 'READY_TO_PACK':
            return at('PACKER');
        case 'PENDING_PACKING':
            return at('PACKER', 'Antrean Packer');
    }

    if (item.reQc?.sentToQcAt) {
        if (!item.reQc.qcDoneAt) return at('QC', 'QC (QC ulang)');
        if (!item.reQc.returnedByQc) return at('QC', 'QC (menunggu diserahkan ke SC)');
    }

    if (item.waitingPutaway) return at('WAITING_PUTAWAY');

    // Bin staging inbound bukan penyimpanan: posisinya tetap mengikuti tahap proses.
    if (item.bin && item.bin.binType !== 'INBOUND_STAGING') return at('STORED', item.bin.code);
    if (item.graded) return at('WAITING_SC');
    if (item.sentToQc) return at('QC');
    if (item.rejectedByQc) return at('INVESTIGATION', 'Investigasi (ditolak QC)');
    return at('INBOUND', item.bin ? `Inbound · ${item.bin.code}` : 'Inbound');
}
