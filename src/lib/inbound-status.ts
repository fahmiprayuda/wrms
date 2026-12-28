/** Posisi paket dari sudut pandang inbound. Murni, aman di client. */
export const INBOUND_STATUSES = ['AT_INBOUND', 'HANDED_OVER_TO_QC', 'RECEIVED_BY_QC', 'REJECTED_BY_QC'] as const;
export type InboundStatus = (typeof INBOUND_STATUSES)[number];

export const INBOUND_STATUS_LABELS: Record<InboundStatus, string> = {
    AT_INBOUND: 'At Inbound',
    HANDED_OVER_TO_QC: 'Handed Over to QC',
    RECEIVED_BY_QC: 'Received by QC',
    REJECTED_BY_QC: 'Ditolak QC',
};

export interface InboundPositionState {
    qcHandoverAt: Date | null;
    qcReceivedAt: Date | null;
    /** Hanya untuk data lama tanpa ReturnShipment, yang waktunya bisa kosong walaupun sudah diproses QC. */
    legacyRmaStatus?: string;
    /** Punya kasus "Ditolak QC" yang masih terbuka. */
    rejected?: boolean;
}

export function getInboundStatus(s: InboundPositionState): InboundStatus {
    if (s.qcReceivedAt) return 'RECEIVED_BY_QC';
    if (s.qcHandoverAt) return 'HANDED_OVER_TO_QC';
    if (s.rejected) return 'REJECTED_BY_QC';
    return s.legacyRmaStatus && s.legacyRmaStatus !== 'RECEIVED' ? 'RECEIVED_BY_QC' : 'AT_INBOUND';
}

/**
 * Paket masih di tangan Inbound dan bisa diserahkan ke QC. Yang ditolak QC lalu digantikan kedatangan baru
 * tinggal menunggu keputusan Lead.
 */
export const isAwaitingQcHandover = (p: { qcHandoverAt: Date | null; qcRejections: { arrivedShipmentId: string | null }[] }) =>
    !p.qcHandoverAt && !p.qcRejections.some((r) => r.arrivedShipmentId);

/** Seperti `isAwaitingQcHandover`, untuk data lama tanpa ReturnShipment. */
export const isLegacyAwaitingQcHandover = (o: { qcHandoverAt: Date | null; status: string }) =>
    !o.qcHandoverAt && o.status === 'RECEIVED';

export function countByInboundStatus(rows: { status: InboundStatus }[]): Record<InboundStatus, number> {
    const counts: Record<InboundStatus, number> = { AT_INBOUND: 0, HANDED_OVER_TO_QC: 0, RECEIVED_BY_QC: 0, REJECTED_BY_QC: 0 };
    for (const row of rows) counts[row.status]++;
    return counts;
}
