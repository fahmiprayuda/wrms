/** Barang yang disatukan lewat QC ulang, menurut tiket yang diminta dari formnya (Issue #135, #139). Murni, aman di client. */
import { isReQcRound, type ArrivalRef } from '@/lib/qc-form-name';
import { ACTIVE_INSTRUCTION_STATUSES, type InstructionStatus } from '@/lib/rl-instruction';

type Time = Date | string | null | undefined;

/** Kolom tiket yang dibutuhkan aturan di file ini, untuk dipakai di query. */
export const mergeTicketSelect = {
    id: true,
    ticketNumber: true,
    status: true,
    sentToQcAt: true,
    qcDoneAt: true,
    rejectReason: true,
    returnItemId: true,
} as const;

export interface MergeTicket {
    id: string;
    ticketNumber: string;
    status: InstructionStatus;
    sentToQcAt: Time;
    qcDoneAt: Time;
    rejectReason?: string | null;
    returnItemId: string;
}

export interface CoverageShipment extends ArrivalRef {
    id: string;
    qcReceivedAt?: Time;
    /** Tiket asal putaran QC ulang. */
    rlInstructionId?: string | null;
    /** Tiket QC ulang yang diminta dari form ini. */
    mergeTicket?: MergeTicket | null;
    investigations?: { status: string }[];
    _count?: { inspectionRecords: number };
}

/** Barang di form ini sudah dinilai bersama barang lain lewat QC ulang yang dimintanya. */
export const isMerged = (shipment: Pick<CoverageShipment, 'mergeTicket'> | null | undefined) => Boolean(shipment?.mergeTicket?.qcDoneAt);

/** Putaran QC ulang yang menilai barang di form ini, atau null. */
export const mergedRound = <S extends CoverageShipment>(shipment: CoverageShipment, shipments: S[]): S | null =>
    (isMerged(shipment) && shipments.find((s) => isReQcRound(s) && s.rlInstructionId === shipment.mergeTicket!.id)) || null;

/** Alasan form ini harus menunggu QC ulang yang dimintanya, atau null. Tiket yang ditolak atau dibatalkan membuka formnya lagi. */
export function mergeWait(shipment: Pick<CoverageShipment, 'mergeTicket'> | null | undefined): string | null {
    const ticket = shipment?.mergeTicket;
    if (!ticket || ticket.qcDoneAt || !ACTIVE_INSTRUCTION_STATUSES.includes(ticket.status)) return null;
    return ticket.sentToQcAt
        ? `Diperiksa bersama barang sebelumnya di form QC Ulang (${ticket.ticketNumber}).`
        : `Menunggu barang sebelumnya dari SC (${ticket.ticketNumber}).`;
}

/** Kedatangan yang barangnya disatukan di putaran ini. Tautannya dilepas bila paketnya dilaporkan tidak ditemukan. */
export const arrivalsOfRound = <S extends CoverageShipment>(round: CoverageShipment, shipments: S[]): S[] =>
    isReQcRound(round) && round.rlInstructionId ? shipments.filter((s) => s.mergeTicket?.id === round.rlInstructionId) : [];
