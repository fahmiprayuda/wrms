/** Aturan checklist serah terima QC -> Stock Control (Issue #67). Murni, aman di client. */
import { z } from 'zod';
import { MAX_WEIGHT_KG } from '@/constants/koli';
import { canReceiveInWarehouse } from '@/lib/permissions';
import { picIdSchema } from '@/lib/pic';
import { isAlreadyStored, type SettlementItem } from '@/lib/order-settlement';

/** Boleh dipilih sebagai penerima manifest yang diserahkan `handedOverById`. */
export const canReceiveForSc = (user: { id: string; role: string }, handedOverById: string | null) =>
    canReceiveInWarehouse(user.role) && user.id !== handedOverById;

export const OWN_MANIFEST_MESSAGE = 'Barang ini Anda serahkan sendiri, jadi harus dicocokkan petugas lain.';

export const MISMATCH_REASONS = ['QTY', 'PCS', 'ITEM', 'WEIGHT'] as const;
export type MismatchReason = (typeof MISMATCH_REASONS)[number];

export const MISMATCH_REASON_LABELS: Record<MismatchReason, string> = {
    QTY: 'Qty beda',
    PCS: 'Isi beda',
    ITEM: 'Barang beda',
    WEIGHT: 'Berat beda',
};

const orderId = z.string().min(1, 'ID RMA wajib diisi.');
const countedQty = z.number().int('Qty harus bilangan bulat.').nonnegative('Qty tidak boleh negatif.');
const countedPcs = z.number().int('Isi harus bilangan bulat.').nonnegative('Isi tidak boleh negatif.');
const reweighedKg = z
    .number()
    .positive('Berat timbang ulang harus lebih dari 0.')
    .max(MAX_WEIGHT_KG, `Berat timbang ulang maksimal ${MAX_WEIGHT_KG} kg.`);
export const MAX_NOTE_LENGTH = 500;
const note = (message: string) =>
    z.string().trim().min(1, message).max(MAX_NOTE_LENGTH, `Catatan maksimal ${MAX_NOTE_LENGTH} karakter.`);

export const checklistEntrySchema = z.discriminatedUnion('result', [
    /** `countedPcs` diisi bila QC mencatat isinya, supaya perubahan QC selama checklist ketahuan. */
    z.object({ result: z.literal('MATCH'), orderId, countedQty, countedPcs: countedPcs.nullish() }),
    z
        .object({
            result: z.literal('MISMATCH'),
            orderId,
            reasons: z.array(z.enum(MISMATCH_REASONS)).min(1, 'Pilih minimal satu jenis selisih.'),
            countedQty: countedQty.optional(),
            countedPcs: countedPcs.optional(),
            reweighedKg: reweighedKg.optional(),
            note: note('Catatan selisih wajib diisi.'),
        })
        .refine((e) => !e.reasons.includes('QTY') || e.countedQty !== undefined, {
            message: 'Isi qty fisik untuk selisih qty.',
        })
        .refine((e) => !e.reasons.includes('PCS') || e.countedPcs !== undefined, {
            message: 'Isi jumlah pcs hasil hitungan untuk selisih isi.',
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
    /** PIC In di Rekap Stock Control. */
    picId: picIdSchema,
});

export const resolveDiscrepancySchema = z.object({
    orderId,
    countedQty,
    countedPcs: countedPcs.optional(),
    reweighedKg: reweighedKg.optional(),
    note: note('Catatan penyelesaian wajib diisi.'),
    picId: picIdSchema,
});

export interface ChecklistOutcome {
    status: 'MATCHED' | 'DISCREPANCY';
    actualQty: number | null;
    actualWeightKg: number | null;
    notes: string | null;
}

/** Data RMA yang dicocokkan SC. `physicalPcs` null berarti QC tidak mencatat isinya. */
export interface ChecklistExpectation {
    quantity: number;
    physicalPcs: number | null;
    weightKg: number | null;
}

/** Centang "cocok" yang tersimpan di browser tidak berlaku lagi setelah QC mengubah qty atau isinya. */
export const isStaleMatch = (entry: ChecklistEntry, expected: ChecklistExpectation) =>
    entry.result === 'MATCH' &&
    (entry.countedQty !== expected.quantity || (entry.countedPcs ?? null) !== expected.physicalPcs);

/** `entry` kosong berarti RMA tidak dicentang, yaitu fisiknya tidak ditemukan. */
export function judgeChecklistEntry(
    rmaNumber: string,
    expected: ChecklistExpectation,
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
        if (isStaleMatch(entry, expected)) {
            throw new Error(
                `RMA ${rmaNumber}: data isi dari QC sekarang ${expected.physicalPcs === null ? 'kosong' : `${expected.physicalPcs} pcs`}. ` +
                    'Muat ulang halaman, lalu cek lagi isinya.'
            );
        }
        return { status: 'MATCHED', actualQty: entry.countedQty, actualWeightKg: null, notes: null };
    }
    if (entry.reasons.includes('PCS') && expected.physicalPcs === null) {
        throw new Error(`RMA ${rmaNumber} tidak punya data isi (pcs), jadi isinya tidak bisa dibandingkan.`);
    }
    if (entry.reasons.includes('WEIGHT') && expected.weightKg === null) {
        throw new Error(`RMA ${rmaNumber} tidak ditimbang saat diserahkan, jadi beratnya tidak bisa dibandingkan.`);
    }
    const details = entry.reasons.map((reason) => {
        if (reason === 'QTY') return `Qty: data ${expected.quantity}, fisik ${entry.countedQty}`;
        if (reason === 'PCS') return `Isi: data ${expected.physicalPcs} pcs, fisik ${entry.countedPcs} pcs`;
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
