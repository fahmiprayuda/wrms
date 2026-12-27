/**
 * Aturan tiket instruksi RL (Issue #43). Murni tanpa dependensi server,
 * sehingga aman dipakai di client component dan mudah dites.
 */
import { z } from 'zod';
import { todayInWib } from '@/lib/wib';

export const INSTRUCTION_TYPES = [
    'SEND_TO_MERCHANT',
    'SEND_TO_CUSTOMER',
    'SEND_TO_SERVICE_CENTER',
    'EXCHANGE_SUPPLIER',
    'SEND_TO_WAREHOUSE_IR',
    'RE_QC',
    'RELOCATION',
] as const;
export type InstructionType = (typeof INSTRUCTION_TYPES)[number];

export const INSTRUCTION_TYPE_LABELS: Record<InstructionType, string> = {
    SEND_TO_MERCHANT: 'Kirim ke Merchant',
    SEND_TO_CUSTOMER: 'Kirim ke Customer',
    SEND_TO_SERVICE_CENTER: 'Kirim ke Service Center',
    EXCHANGE_SUPPLIER: 'Tukar Guling (Supplier)',
    SEND_TO_WAREHOUSE_IR: 'IR (Inventory Request)',
    RE_QC: 'QC Ulang',
    RELOCATION: 'Relokasi',
};

/** Jenis yang membuat barang keluar dari gudang return. */
export const SHIPPING_TYPES: readonly InstructionType[] = [
    'SEND_TO_MERCHANT',
    'SEND_TO_CUSTOMER',
    'SEND_TO_SERVICE_CENTER',
    'EXCHANGE_SUPPLIER',
    'SEND_TO_WAREHOUSE_IR',
];
export const isShippingType = (type: InstructionType) => SHIPPING_TYPES.includes(type);

export type InstructionStatus = 'OPEN' | 'IN_PROGRESS' | 'DONE' | 'REJECTED' | 'CANCELLED';
export const ACTIVE_INSTRUCTION_STATUSES: InstructionStatus[] = ['OPEN', 'IN_PROGRESS'];
export const INSTRUCTION_STATUS_LABELS: Record<InstructionStatus, string> = {
    OPEN: 'Menunggu SC',
    IN_PROGRESS: 'Dikerjakan',
    DONE: 'Selesai',
    REJECTED: 'Ditolak',
    CANCELLED: 'Dibatalkan',
};

export const canManageInstruction = (role?: string | null) => role === 'REVERSE_LOGISTIC' || role === 'SUPER_ADMIN';
export const canHandleInstruction = (role?: string | null) =>
    role === 'OPERATOR' || role === 'WAREHOUSE_LEAD' || role === 'SUPER_ADMIN';

/**
 * Alasan tanggal pickup (YYYY-MM-DD) ditolak, atau null. Hari ini (WIB) masih boleh. `current` adalah tanggal
 * yang sudah tersimpan di tiket: boleh dipakai lagi walaupun sudah lewat, supaya AWB yang menyusul bisa diisi.
 */
export function pickupDateProblem(date: string, current: Date | null = null, now: Date = new Date()): string | null {
    if (date >= todayInWib(now) || date === current?.toISOString().slice(0, 10)) return null;
    return 'Tanggal pickup sudah lewat. Pilih hari ini atau setelahnya.';
}

const optionalText = z.string().trim().max(500).optional().default('');

export const instructionInputSchema = z
    .object({
        returnItemId: z.string().min(1, 'Barang wajib dipilih.'),
        type: z.enum(INSTRUCTION_TYPES, { error: 'Jenis instruksi tidak dikenal.' }),
        destinationName: optionalText,
        scheduledDate: z.union([z.iso.date('Tanggal pickup harus YYYY-MM-DD.'), z.literal('')]).optional().default(''),
        destinationBinCode: optionalText,
        reason: optionalText,
        logisticsPartner: optionalText,
        outboundAwb: optionalText,
    })
    .superRefine((v, ctx) => {
        const require = (ok: string, message: string) => {
            if (!ok) ctx.addIssue({ code: 'custom', message });
        };
        if (isShippingType(v.type)) {
            require(v.destinationName, 'Tujuan wajib diisi.');
            require(v.scheduledDate, 'Tanggal pickup wajib diisi.');
            const problem = v.scheduledDate && pickupDateProblem(v.scheduledDate);
            if (problem) ctx.addIssue({ code: 'custom', message: problem });
        } else {
            require(v.reason, 'Alasan wajib diisi.');
            if (v.type === 'RELOCATION') require(v.destinationBinCode, 'Bin tujuan wajib diisi.');
        }
    });
export type InstructionInput = z.input<typeof instructionInputSchema>;
export type ParsedInstruction = z.output<typeof instructionInputSchema>;

export const createInstructionsSchema = z.object({
    instructions: z.array(instructionInputSchema).min(1, 'Minimal 1 barang.').max(1000, 'Maksimal 1000 barang sekali kirim.'),
});

export const instructionActionSchema = z.discriminatedUnion('action', [
    z.object({ action: z.literal('CANCEL') }),
    z.object({ action: z.literal('ACCEPT') }),
    z.object({ action: z.literal('REJECT'), reason: z.string().trim().min(5, 'Alasan penolakan minimal 5 karakter.') }),
    z.object({
        action: z.literal('UPDATE_SHIPPING'),
        scheduledDate: z.iso.date('Tanggal pickup wajib diisi (YYYY-MM-DD).'),
        logisticsPartner: z.string().trim().max(500).optional().default(''),
        outboundAwb: z.string().trim().max(500).optional().default(''),
    }),
]);
export type InstructionAction = z.infer<typeof instructionActionSchema>;

export const executeInstructionSchema = z.discriminatedUnion('action', [
    z.object({ action: z.literal('RELOCATE'), binCode: z.string().trim().min(1, 'Kode bin wajib diisi.') }),
    z.object({ action: z.literal('RECEIVE_FROM_QC'), binCode: z.string().trim().min(1, 'Kode bin wajib diisi.') }),
]);

/** Serah terima QC ulang: beberapa tiket sekaligus dalam satu surat jalan. */
export const reQcHandoverSchema = z.object({
    direction: z.enum(['SC_TO_QC', 'QC_TO_SC']),
    ticketIds: z.array(z.string().min(1)).min(1, 'Pilih minimal 1 tiket.').max(200),
    receiverId: z.string().min(1, 'Petugas penerima wajib dipilih.'),
    notes: z.string().trim().max(500).optional().default(''),
});
export const canReturnFromQc = (role?: string | null) =>
    role === 'QC_INSPECTOR' || role === 'WAREHOUSE_LEAD' || role === 'SUPER_ADMIN';

export const handToPackerSchema = z.object({
    ticketIds: z.array(z.string().min(1)).min(1, 'Pilih minimal 1 tiket.').max(200),
    packerId: z.string().min(1, 'Petugas Packer wajib dipilih.'),
});

export interface ExecutionState {
    type: InstructionType;
    status: InstructionStatus;
    sentToQcAt: Date | string | null;
    qcDoneAt: Date | string | null;
    /** QC ulang: QC sudah menyerahkan kembali lewat surat jalan. */
    returnedByQc: boolean;
    /** Barang tersimpan di bin dan belum masuk jalur Packer. */
    inStorage: boolean;
}

export type NextStep = 'RELOCATE' | 'HAND_TO_PACKER' | 'SEND_TO_QC' | 'WAITING_QC' | 'WAITING_RETURN' | 'RECEIVE_FROM_QC' | null;

/** Aksi SC berikutnya untuk sebuah tiket. Dipakai UI dan server supaya aturannya sama. */
export function nextExecutionStep(t: ExecutionState): NextStep {
    if (t.status !== 'IN_PROGRESS') return null;
    if (t.type === 'RE_QC') {
        if (!t.sentToQcAt) return 'SEND_TO_QC';
        if (!t.qcDoneAt) return 'WAITING_QC';
        return t.returnedByQc ? 'RECEIVE_FROM_QC' : 'WAITING_RETURN';
    }
    if (!t.inStorage) return null;
    return t.type === 'RELOCATION' ? 'RELOCATE' : 'HAND_TO_PACKER';
}

export interface EligibilityItem {
    handoverComplete: boolean;
    orderCancelled: boolean;
    released: boolean;
    underInvestigation: boolean;
    hasActiveTicket: boolean;
}

/** Alasan barang tidak bisa diberi instruksi, atau null bila bisa. */
export function ineligibleReason(item: EligibilityItem): string | null {
    if (!item.handoverComplete) return 'Barang belum diterima di gudang.';
    if (item.orderCancelled) return 'RMA sudah dibatalkan.';
    if (item.released) return 'Barang sudah keluar dari gudang.';
    if (item.underInvestigation) return 'Barang sedang diinvestigasi atau dinyatakan hilang.';
    if (item.hasActiveTicket) return 'Sudah punya tiket instruksi aktif.';
    return null;
}

/**
 * Keputusan outbound: instruksi RL adalah satu-satunya acuan.
 * `ticketType` adalah jenis tiket aktif barang, null bila tidak ada.
 */
export function evaluateOutboundRelease(ticketType: InstructionType | null) {
    if (!ticketType) return { outcome: 'HOLD_UNSCHEDULED' as const, reason: 'TIDAK ADA instruksi pengiriman dari RL.' };
    if (!isShippingType(ticketType)) {
        return {
            outcome: 'HOLD_MISMATCH' as const,
            reason: `Instruksi RL yang aktif adalah "${INSTRUCTION_TYPE_LABELS[ticketType]}", bukan pengiriman.`,
        };
    }
    return { outcome: 'OK' as const, reason: null };
}
