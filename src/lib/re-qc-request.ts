/** Permintaan QC Ulang dari form paket susulan (Issue #135). Murni, dipakai server dan client. */
import { z } from 'zod';
import { isPackageMissing } from '@/lib/investigation';
import { coveringRound, type CoverageOrder, type CoverageShipment } from '@/lib/re-qc-coverage';
import { INSTRUCTION_TYPE_LABELS, type InstructionType } from '@/lib/rl-instruction';

export const REQUEST_RE_QC_ROLE_MESSAGE = 'Hanya QC, Warehouse Lead, atau Super Admin yang bisa meminta QC Ulang.';

export const reQcRequestSchema = z.object({
    shipmentId: z.string().min(1, 'Paket susulan wajib dipilih.'),
    reason: z.string().trim().min(5, 'Alasan wajib diisi (minimal 5 karakter).').max(500, 'Alasan maksimal 500 karakter.'),
});

/** Isian awal alasan, supaya petugas tidak mengetik dari nol. */
export const defaultReQcReason = (trackingNumber: string) =>
    `Paket susulan ${trackingNumber} sudah datang. Periksa bersama barang pertama.`;

/** Alasan QC Ulang tidak bisa diminta dari kedatangan ini, atau null. */
export function requestArrivalProblem(arrival: CoverageShipment, order: CoverageOrder, itemId: string): string | null {
    if (arrival.shipmentType !== 'SUPPLEMENTARY') return 'QC Ulang hanya bisa diminta dari form paket susulan.';
    if (!arrival.qcReceivedAt) return 'Paket susulannya belum di-scan terima QC.';
    if (isPackageMissing(arrival)) return 'Paket susulannya sedang dicari atau dinyatakan hilang.';
    const inspected = (arrival._count?.inspectionRecords ?? 0) > 0 || coveringRound(arrival, order, itemId) !== null;
    return inspected ? 'Paket susulannya sudah dinilai.' : null;
}

interface TicketRef {
    type: InstructionType;
    ticketNumber: string;
}

export interface ReQcRequestState {
    /** Tiket aktif barang pertama. */
    ticket: TicketRef | null;
    /** Alasan barang pertama tidak bisa QC ulang, selain tiketnya. */
    ineligibleReason: string | null;
    /** RMA lain yang masih satu box di Stock Control. */
    boxmates: { rmaNumber: string; ticket: { type: InstructionType } | null }[];
}

/** Alasan QC Ulang belum bisa diminta untuk barang pertama, atau null. */
export function requestItemProblem({ ticket, ineligibleReason, boxmates }: ReQcRequestState): string | null {
    if (ticket?.type === 'RE_QC') return `Sudah ada tiket QC Ulang ${ticket.ticketNumber}.`;
    if (ticket) return `Barang pertama punya tiket ${ticket.ticketNumber} (${INSTRUCTION_TYPE_LABELS[ticket.type]}). Minta RL membatalkannya dulu.`;
    if (ineligibleReason) return ineligibleReason;
    // Isi box diambil utuh, jadi tiket jenis lain di box itu harus dibatalkan dulu (Issue #123).
    const other = boxmates.find((m) => m.ticket && m.ticket.type !== 'RE_QC');
    return other
        ? `Barang pertama satu box dengan ${other.rmaNumber} yang punya tiket ${INSTRUCTION_TYPE_LABELS[other.ticket!.type]}. Minta RL membatalkannya dulu.`
        : null;
}

/** Yang ditampilkan di form sebelum QC Ulang diminta. */
export interface ReQcRequestOption {
    problem: string | null;
    /** RMA lain di box yang sama, yang ikut dibuatkan tiket. */
    boxmates: string[];
}
