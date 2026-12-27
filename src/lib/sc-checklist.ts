/** Aturan checklist serah terima QC -> Stock Control (Issue #67). Murni, aman di client. */
import { z } from 'zod';
import { MAX_WEIGHT_KG } from '@/constants/koli';
import { isAlreadyStored, type SettlementItem } from '@/lib/order-settlement';

/** Belum ada peran khusus Stock Control, jadi petugasnya memakai peran ini. */
const SC_RECEIVER_ROLES: string[] = ['OPERATOR', 'WAREHOUSE_LEAD'];

/** Boleh dipilih sebagai penerima manifest yang diserahkan `handedOverById`. */
export const canReceiveForSc = (user: { id: string; role: string }, handedOverById: string | null) =>
    SC_RECEIVER_ROLES.includes(user.role) && user.id !== handedOverById;

export const OWN_MANIFEST_MESSAGE = 'Barang ini Anda serahkan sendiri, jadi harus dicocokkan petugas lain.';

export const MISMATCH_REASONS = ['QTY', 'ITEM', 'WEIGHT'] as const;
export type MismatchReason = (typeof MISMATCH_REASONS)[number];

export const MISMATCH_REASON_LABELS: Record<MismatchReason, string> = {
    QTY: 'Qty beda',
    ITEM: 'Barang beda',
    WEIGHT: 'Berat beda',
};

const orderId = z.string().min(1, 'ID RMA wajib diisi.');
const countedQty = z.number().int('Qty harus bilangan bulat.').nonnegative('Qty tidak boleh negatif.');
const reweighedKg = z
    .number()
    .positive('Berat timbang ulang harus lebih dari 0.')
    .max(MAX_WEIGHT_KG, `Berat timbang ulang maksimal ${MAX_WEIGHT_KG} kg.`);
export const MAX_NOTE_LENGTH = 500;
const note = (message: string) =>
    z.string().trim().min(1, message).max(MAX_NOTE_LENGTH, `Catatan maksimal ${MAX_NOTE_LENGTH} karakter.`);

export const checklistEntrySchema = z.discriminatedUnion('result', [
    z.object({ result: z.literal('MATCH'), orderId, countedQty }),
    z
        .object({
            result: z.literal('MISMATCH'),
            orderId,
            reasons: z.array(z.enum(MISMATCH_REASONS)).min(1, 'Pilih minimal satu jenis selisih.'),
            countedQty: countedQty.optional(),
            reweighedKg: reweighedKg.optional(),
            note: note('Catatan selisih wajib diisi.'),
        })
        .refine((e) => !e.reasons.includes('QTY') || e.countedQty !== undefined, {
            message: 'Isi qty fisik untuk selisih qty.',
        })
        .refine((e) => !e.reasons.includes('WEIGHT') || e.reweighedKg !== undefined, {
            message: 'Isi hasil timbang ulang untuk selisih berat.',
        }),
]);
export type ChecklistEntry = z.infer<typeof checklistEntrySchema>;

/** RMA di manifest yang tidak dikirim di `entries` dianggap tidak dicentang. */
export const completeChecklistSchema = z.object({
    manifestId: z.string().min(1, 'ID manifest wajib diisi.'),
    entries: z
        .array(checklistEntrySchema)
        .refine((list) => new Set(list.map((e) => e.orderId)).size === list.length, 'Ada RMA yang tercatat dua kali.'),
    /** Kode yang di-scan tetapi tidak ada di manifest. */
    unlistedCodes: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
    /** Catatan SC per RMA. Terpisah dari `entries` karena RMA yang tidak dicentang pun boleh punya catatan. */
    scNotes: z
        .array(z.object({ orderId, note: note('Catatan SC tidak boleh kosong.') }))
        .refine((list) => new Set(list.map((n) => n.orderId)).size === list.length, 'Ada catatan SC ganda untuk satu RMA.')
        .default([]),
});

export const resolveDiscrepancySchema = z.object({
    orderId,
    countedQty,
    reweighedKg: reweighedKg.optional(),
    note: note('Catatan penyelesaian wajib diisi.'),
});

export interface ChecklistOutcome {
    status: 'MATCHED' | 'DISCREPANCY';
    actualQty: number | null;
    actualWeightKg: number | null;
    notes: string | null;
}

/** `entry` kosong berarti RMA tidak dicentang, yaitu fisiknya tidak ditemukan. */
export function judgeChecklistEntry(
    rmaNumber: string,
    expected: { quantity: number; weightKg: number | null },
    entry: ChecklistEntry | undefined
): ChecklistOutcome {
    if (!entry) {
        return {
            status: 'DISCREPANCY',
            actualQty: 0,
            actualWeightKg: null,
            notes: 'Fisik tidak ditemukan saat checklist (tidak dicentang).',
        };
    }
    if (entry.result === 'MATCH') {
        if (entry.countedQty !== expected.quantity) {
            throw new Error(
                `RMA ${rmaNumber}: qty fisik ${entry.countedQty} tidak sama dengan data ${expected.quantity}. Tandai sebagai selisih.`
            );
        }
        return { status: 'MATCHED', actualQty: entry.countedQty, actualWeightKg: null, notes: null };
    }
    if (entry.reasons.includes('WEIGHT') && expected.weightKg === null) {
        throw new Error(`RMA ${rmaNumber} tidak ditimbang saat diserahkan, jadi beratnya tidak bisa dibandingkan.`);
    }
    const details = entry.reasons.map((reason) => {
        if (reason === 'QTY') return `Qty: data ${expected.quantity}, fisik ${entry.countedQty}`;
        if (reason === 'WEIGHT') return `Berat: data ${expected.weightKg} kg, timbang ulang ${entry.reweighedKg} kg`;
        return MISMATCH_REASON_LABELS[reason];
    });
    return {
        status: 'DISCREPANCY',
        actualQty: entry.reasons.includes('QTY') ? (entry.countedQty ?? null) : null,
        actualWeightKg: entry.reasons.includes('WEIGHT') ? (entry.reweighedKg ?? null) : null,
        notes: `${details.join('. ')}. Catatan: ${entry.note}`,
    };
}

/** Barang yang ikut dicek SC: jalur storage, masih di gudang, dan belum tersimpan. */
export function isScPending(item: SettlementItem): boolean {
    return (
        item.packingStatus === 'NOT_APPLICABLE' &&
        !item.outboundReleasedAt &&
        !item.investigations?.some((i) => i.status === 'CLOSED_LOST') &&
        !isAlreadyStored(item)
    );
}

/** Berat yang berlaku: hasil timbang ulang SC bila ada, selain itu berat serah terima. */
export function effectiveWeightKg(row: { weightKg: number | null; scActualWeightKg: number | null }): number | null {
    return row.scActualWeightKg ?? row.weightKg;
}
