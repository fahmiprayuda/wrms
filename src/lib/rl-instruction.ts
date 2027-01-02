/**
 * Aturan tiket instruksi RL (Issue #43). Murni tanpa dependensi server,
 * sehingga aman dipakai di client component dan mudah dites.
 */
import { z } from 'zod';
import type { PositionStage } from '@/lib/item-position';
import { picIdSchema } from '@/lib/pic';
import { binProblem, isTransitBin } from '@/lib/storage';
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

export const executeInstructionSchema = z.object({
    action: z.literal('RELOCATE'),
    binCode: z.string().trim().min(1, 'Kode bin wajib diisi.'),
    picId: picIdSchema,
});

const MIN_REASON = 5;

/** Bukti barang yang diambil dari rak: hasil scan, atau alasan bila barcode-nya rusak. */
const pickEvidenceSchema = z
    .object({
        ticketId: z.string().min(1, 'Tiket wajib dipilih.'),
        method: z.enum(['SCAN', 'MANUAL']),
        scannedCode: z.string().trim().max(100).optional(),
        manualReason: z.string().trim().max(300, 'Alasan maksimal 300 karakter.').optional(),
    })
    .refine((v) => v.method !== 'SCAN' || Boolean(v.scannedCode), 'Hasil scan wajib menyertakan kodenya.')
    .refine((v) => v.method !== 'MANUAL' || (v.manualReason?.length ?? 0) >= MIN_REASON, {
        message: `Alasan wajib diisi (minimal ${MIN_REASON} karakter) untuk barang yang tidak di-scan.`,
    });
export type PickEvidence = z.infer<typeof pickEvidenceSchema>;

/** SC menyerahkan barang QC ulang ke QC dalam satu surat jalan. */
export const reQcHandoverSchema = z.object({
    items: z
        .array(pickEvidenceSchema)
        .min(1, 'Scan minimal 1 barang.')
        .max(200, 'Maksimal 200 barang per surat jalan.')
        .refine((l) => new Set(l.map((i) => i.ticketId)).size === l.length, 'Ada barang yang tercatat dua kali.'),
    receiverId: z.string().min(1, 'Petugas QC penerima wajib dipilih.'),
    picId: picIdSchema,
    notes: z.string().trim().max(500).optional().default(''),
});

/** Barang tidak ada di rak saat mau diambil SC. */
export const pickingMissingSchema = z.object({
    notes: z
        .string()
        .trim()
        .min(MIN_REASON, `Catatan wajib diisi (minimal ${MIN_REASON} karakter).`)
        .max(500, 'Catatan maksimal 500 karakter.'),
});

export const handToPackerSchema = z.object({
    ticketIds: z.array(z.string().min(1)).min(1, 'Pilih minimal 1 tiket.').max(200),
    packerId: z.string().min(1, 'Petugas Packer wajib dipilih.'),
    picId: picIdSchema,
});

export interface ExecutionState {
    type: InstructionType;
    status: InstructionStatus;
    sentToQcAt: Date | string | null;
    /** Barang ada di rak: tidak sedang di QC, menunggu putaway, dicari, atau di jalur Packer. */
    inStorage: boolean;
    /** Alasan box-nya belum bisa dikerjakan utuh (Issue #123). */
    boxProblem?: string | null;
}

export type NextStep = 'RELOCATE' | 'HAND_TO_PACKER' | 'PICK_FOR_QC' | 'WAITING_QC' | null;

/** Aksi SC berikutnya untuk sebuah tiket. Dipakai UI dan server supaya aturannya sama. */
export function nextExecutionStep(t: ExecutionState): NextStep {
    if (t.status !== 'IN_PROGRESS') return null;
    // Setelah QC menyimpan hasilnya, tiket QC ulang selesai dan barangnya lewat QC → Stock Control (Issue #113).
    if (t.type === 'RE_QC') return t.sentToQcAt ? 'WAITING_QC' : 'PICK_FOR_QC';
    if (!t.inStorage) return null;
    return t.type === 'RELOCATION' ? 'RELOCATE' : 'HAND_TO_PACKER';
}

/** Tiket yang bisa dikerjakan SC sekarang. Tiket QC ulang tetap di daftar ambil walaupun barangnya belum ada di rak. */
export function isTicketReady(t: ExecutionState): boolean {
    const step = nextExecutionStep(t);
    return t.inStorage && !t.boxProblem && step !== null && step !== 'WAITING_QC';
}

/** Alasan barang tidak bisa diminta QC ulang, atau null. SC mengambilnya dari rak, jadi barangnya harus ada di sana. */
export function reQcIneligibleReason(item: {
    graded: boolean;
    bin: { binType: string } | null;
    position: { stage: PositionStage; label: string };
}): string | null {
    if (item.position.stage !== 'STORED' || !item.bin || isTransitBin(item.bin.binType)) {
        return `QC Ulang hanya untuk barang yang tersimpan di rak (posisi sekarang: ${item.position.label}).`;
    }
    return item.graded ? null : 'Barang belum pernah dinilai QC.';
}

/** Alasan barang tidak bisa direlokasi ke bin ini, atau null. Dipakai saat membuat tiket dan Upload Excel. */
export function relocationProblem(
    code: string,
    bin: { id: string; code: string; binType: string } | null | undefined,
    currentBinId: string | null
): string | null {
    if (!bin) return `Bin "${code}" tidak ditemukan.`;
    if (bin.id === currentBinId) return `Barang sudah ada di bin ${bin.code}.`;
    return binProblem(bin);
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
 * Barang yang prosesnya berhenti karena menunggu RL (Issue #141). Yang tersimpan di storage tidak termasuk, karena RL
 * memeriksa stok sendiri. Tiket yang ditolak SC hanya dihitung bila dibuat RL: permintaan QC kembali ke antrean QC.
 */
export function needsInstruction(item: {
    packingStatus: string;
    lastTicket: { status: InstructionStatus; createdByRole: string } | null;
}): boolean {
    return item.packingStatus !== 'NOT_APPLICABLE' || isRejectedRlTicket(item.lastTicket);
}

export const isRejectedRlTicket = (ticket: { status: InstructionStatus; createdByRole: string } | null) =>
    ticket?.status === 'REJECTED' && canManageInstruction(ticket.createdByRole);

/** AWB keluar yang dipakai lebih dari satu RMA, atau null. Tanpa ini baru ditolak saat serah ke kurir. */
export function sharedAwbProblem(rows: { rmaNumber: string; outboundAwb: string }[]): string | null {
    const rmasOf = new Map<string, Set<string>>();
    for (const { rmaNumber, outboundAwb } of rows) {
        const awb = outboundAwb.trim().toUpperCase();
        if (awb) rmasOf.set(awb, new Set([...(rmasOf.get(awb) ?? []), rmaNumber]));
    }
    const shared = [...rmasOf].find(([, rmas]) => rmas.size > 1);
    return shared ? `AWB ${shared[0]} dipakai ${[...shared[1]].join(', ')}. Satu AWB hanya untuk satu RMA.` : null;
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

/** Tiket baru ini melepas HOLD barangnya di Outbound (Issue #119). Relokasi dan QC Ulang tidak. */
export const releasesHold = (reconciliationStatus: string, ticketType: InstructionType) =>
    reconciliationStatus.startsWith('HOLD') && evaluateOutboundRelease(ticketType).outcome === 'OK';
