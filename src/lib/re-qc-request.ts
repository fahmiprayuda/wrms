/** Permintaan QC Ulang dari form QC, supaya barang RMA yang sama disatukan (Issue #135, #139). Murni, dipakai server dan client. */
import { z } from 'zod';
import { isPackageMissing } from '@/lib/investigation';
import { isMerged, mergeWait, type CoverageShipment } from '@/lib/re-qc-coverage';
import { INSTRUCTION_TYPE_LABELS, type InstructionType } from '@/lib/rl-instruction';

export const REQUEST_RE_QC_ROLE_MESSAGE = 'Hanya QC, Warehouse Lead, atau Super Admin yang bisa meminta QC Ulang.';

export const MAX_REASON_LENGTH = 500;
export const reQcRequestSchema = z.object({
    shipmentId: z.string().min(1, 'Form QC wajib dipilih.'),
    returnItemId: z.string('Barang yang diturunkan wajib dipilih.').min(1, 'Barang yang diturunkan wajib dipilih.'),
    reason: z
        .string()
        .trim()
        .min(5, 'Alasan wajib diisi (minimal 5 karakter).')
        .max(MAX_REASON_LENGTH, `Alasan maksimal ${MAX_REASON_LENGTH} karakter.`),
});

/** Isian awal alasan, supaya petugas tidak mengetik dari nol. Yang sudah diisi di form ikut disebut. */
export function defaultReQcReason(
    trackingNumber: string,
    form: { content?: string | null; quantity?: string; storage?: string | null; notes?: string } = {}
): string {
    const details = [form.content, form.quantity?.trim() && `${form.quantity.trim()} qty`].filter(Boolean).join(', ');
    return [
        `Paket ${trackingNumber}${details && ` (${details})`} sudah datang.`,
        form.storage ? `Satukan dengan barang yang sudah ada di ${form.storage}.` : 'Periksa bersama barang sebelumnya.',
        form.notes?.trim() && `Catatan QC: ${form.notes.trim()}`,
    ]
        .filter(Boolean)
        .join(' ')
        .slice(0, MAX_REASON_LENGTH);
}

/** Alasan QC Ulang tidak bisa diminta dari form ini, atau null. */
export function requestArrivalProblem(arrival: CoverageShipment): string | null {
    if (!arrival.qcReceivedAt) return 'Paketnya belum di-scan terima QC.';
    if (isPackageMissing(arrival)) return 'Paketnya sedang dicari atau dinyatakan hilang.';
    if (isMerged(arrival) || (arrival._count?.inspectionRecords ?? 0) > 0) return 'Paketnya sudah dinilai.';
    return mergeWait(arrival);
}

interface TicketRef {
    type: InstructionType;
    ticketNumber: string;
}

export interface ReQcRequestState {
    /** Tiket aktif barang yang mau diturunkan. */
    ticket: TicketRef | null;
    /** Alasan barangnya tidak bisa QC ulang, selain tiketnya. */
    ineligibleReason: string | null;
    /** Barangnya sendiri sedang menunggu disatukan dengan barang lain. */
    merging: boolean;
    /** RMA lain yang masih satu box di Stock Control. */
    boxmates: { rmaNumber: string; ticket: { type: InstructionType } | null }[];
}

/** Alasan QC Ulang belum bisa diminta untuk barang ini, atau null. Tiket QC Ulang yang sudah berjalan boleh diikuti. */
export function requestItemProblem({ ticket, ineligibleReason, merging, boxmates }: ReQcRequestState): string | null {
    if (merging) return 'Barang ini sedang menunggu disatukan dengan barang lain.';
    if (ticket?.type === 'RE_QC') return null;
    if (ticket) return `Barang ini punya tiket ${ticket.ticketNumber} (${INSTRUCTION_TYPE_LABELS[ticket.type]}). Minta RL membatalkannya dulu.`;
    if (ineligibleReason) return ineligibleReason;
    // Isi box diambil utuh, jadi tiket jenis lain di box itu harus dibatalkan dulu (Issue #123).
    const other = boxmates.find((m) => m.ticket && m.ticket.type !== 'RE_QC');
    return other
        ? `Barang ini satu box dengan ${other.rmaNumber} yang punya tiket ${INSTRUCTION_TYPE_LABELS[other.ticket!.type]}. Minta RL membatalkannya dulu.`
        : null;
}

/** Barang lain dari RMA yang sama, yang bisa diminta turun dari rak. */
export interface ReQcTarget {
    returnItemId: string;
    /** Storage dan raknya, atau posisinya bila belum di rak. */
    place: string;
    /** Kedatangan yang membawanya. */
    arrival: string;
    quantity: number;
    problem: string | null;
    /** Tiket QC Ulang yang sudah berjalan. Permintaan ini ikut tiket itu. */
    ticketNumber: string | null;
    /** RMA lain di box yang sama, yang ikut dibuatkan tiket. */
    boxmates: string[];
}
