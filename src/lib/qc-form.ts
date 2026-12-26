/** Aturan form QC: hasil cek, tujuan barang, dan grade (Issue #89). Murni, aman di client. */
import { z } from 'zod';
import { InspectionGrade } from '@/types/domain';

const QC_ROLES: readonly string[] = ['QC_INSPECTOR', 'WAREHOUSE_LEAD', 'SUPER_ADMIN'];
export const canInspect = (role: string | null | undefined) => Boolean(role && QC_ROLES.includes(role));
export const INSPECT_ROLE_MESSAGE = 'Hanya QC, Warehouse Lead, atau Super Admin yang bisa menyimpan hasil QC.';

export const MAX_QC_PHOTOS = 10;

export const SHIP_OUT_ACTION_CODES = ['RETURN_TO_MP', 'RETURN_TO_CUSTOMER'] as const;

const answer = (name: string) => z.boolean(`${name} belum dipilih.`);
const quantity = z
    .number('Qty fisik wajib diisi.')
    .int('Qty fisik harus bilangan bulat.')
    .min(1, 'Qty fisik minimal 1.')
    .max(9999, 'Qty fisik maksimal 9999.');

export const qcChecksSchema = z.object({
    matchesSystem: answer('Barang sesuai sistem'),
    physicalQuantity: quantity,
    goodsType: z.enum(['CG', 'NCG'], 'Jenis barang belum dipilih.'),
    sealIntact: answer('Kemasan / segel'),
    itemDamaged: answer('Kondisi barang'),
    functionCheck: z.enum(['NORMAL', 'FAULTY', 'NOT_TESTED'], 'Fungsi belum dipilih.'),
    isComplete: answer('Kelengkapan'),
    matchesDescription: answer('Sesuai alasan customer'),
}, 'Hasil cek wajib diisi.');
export type QcChecks = z.infer<typeof qcChecksSchema>;

export const qcDestinationSchema = z.discriminatedUnion(
    'type',
    [
        z.object({
            type: z.literal('STORAGE'),
            categoryCode: z.string('Storage belum dipilih.').trim().min(1, 'Storage belum dipilih.').max(40),
        }),
        z.object({
            type: z.literal('SHIP_OUT'),
            actionCode: z.enum(SHIP_OUT_ACTION_CODES, 'Pilih Send MP atau Send Cust.'),
        }),
    ],
    'Tujuan barang belum dipilih.'
);
export type QcDestination = z.infer<typeof qcDestinationSchema>;

export const createInspectionSchema = z.object({
    returnItemId: z.string('Barang wajib dipilih.').min(1, 'Barang wajib dipilih.'),
    shipmentId: z.string().nullish(),
    checks: qcChecksSchema,
    notes: z
        .string('Catatan wajib diisi.')
        .trim()
        .min(1, 'Catatan wajib diisi.')
        .max(500, 'Catatan maksimal 500 karakter.'),
    photoUrls: z
        .array(
            z
                .string()
                .trim()
                .regex(/^(\/uploads\/|https?:\/\/)/, 'Format URL foto tidak valid.'),
            'Lampirkan minimal 1 foto.'
        )
        .min(1, 'Lampirkan minimal 1 foto.')
        .max(MAX_QC_PHOTOS, `Maksimal ${MAX_QC_PHOTOS} foto.`),
    destination: qcDestinationSchema,
});
export type CreateInspectionInput = z.infer<typeof createInspectionSchema>;

type Option = { value: string | boolean; label: string };
type CheckKey = Exclude<keyof QcChecks, 'physicalQuantity'>;

/** Pertanyaan pilihan di form, juga dipakai untuk menampilkan hasilnya. */
export const QC_CHECK_FIELDS: { key: CheckKey; label: string; options: Option[] }[] = [
    { key: 'matchesSystem', label: 'Barang sesuai sistem', options: [{ value: true, label: 'Ya' }, { value: false, label: 'Tidak' }] },
    { key: 'goodsType', label: 'Jenis barang', options: [{ value: 'CG', label: 'CG' }, { value: 'NCG', label: 'NCG' }] },
    { key: 'sealIntact', label: 'Kemasan / segel', options: [{ value: true, label: 'Utuh' }, { value: false, label: 'Terbuka / rusak' }] },
    { key: 'itemDamaged', label: 'Kondisi barang', options: [{ value: false, label: 'Bagus' }, { value: true, label: 'Rusak' }] },
    {
        key: 'functionCheck',
        label: 'Fungsi',
        options: [
            { value: 'NORMAL', label: 'Normal' },
            { value: 'FAULTY', label: 'Bermasalah' },
            { value: 'NOT_TESTED', label: 'Tidak dites' },
        ],
    },
    { key: 'isComplete', label: 'Kelengkapan', options: [{ value: true, label: 'Lengkap' }, { value: false, label: 'Kurang' }] },
    { key: 'matchesDescription', label: 'Sesuai alasan customer', options: [{ value: true, label: 'Ya' }, { value: false, label: 'Tidak' }] },
];

/** Hasil cek yang tersimpan. Kolomnya null untuk hasil QC sebelum Issue #89. */
export type StoredChecks = { [K in keyof QcChecks]: QcChecks[K] | null } & { systemQuantity: number | null };

/** Baris hasil cek untuk detail dan slip. Hasil lama hanya menampilkan yang memang pernah dicatat. */
export function describeChecks(record: StoredChecks): { label: string; value: string }[] {
    const rows = QC_CHECK_FIELDS.flatMap(({ key, label, options }) => {
        const option = options.find((o) => o.value === record[key]);
        return option ? [{ label, value: option.label }] : [];
    });
    if (record.physicalQuantity === null) return rows;
    const differs = record.systemQuantity !== null && record.systemQuantity !== record.physicalQuantity;
    return [
        { label: 'Qty fisik', value: `${record.physicalQuantity} pcs${differs ? ` (sistem ${record.systemQuantity})` : ''}` },
        ...rows,
    ];
}

/**
 * Qty menurut sistem. `ReturnItem.quantity` berisi qty fisik setelah QC pertama, jadi angka aslinya
 * dibaca dari hasil QC. `records` diurutkan dari yang terbaru.
 */
export function systemQuantityOf(item: { quantity: number }, records: { systemQuantity: number | null }[]): number {
    return records.find((r) => r.systemQuantity !== null)?.systemQuantity ?? item.quantity;
}

/** Grade hanya bergantung pada hasil cek. Storage bebas dipilih QC, jadi tidak ikut menentukan. */
export function gradeFromChecks(checks: QcChecks, systemQuantity: number): InspectionGrade {
    const faulty = checks.functionCheck === 'FAULTY';
    if (checks.itemDamaged && faulty) return InspectionGrade.GRADE_D;
    if (checks.itemDamaged || faulty) return InspectionGrade.GRADE_C;
    const flawless =
        checks.matchesSystem && checks.isComplete && checks.sealIntact && checks.physicalQuantity === systemQuantity;
    return flawless ? InspectionGrade.GRADE_A : InspectionGrade.GRADE_B;
}

/** Tujuan barang: "Keep WH", "Send MP", atau "Keep WH → Kembali ke Gudang" untuk hasil lama. */
export function destinationLabel(record: {
    qcCategoryLabel?: string | null;
    qcActionLabel?: string | null;
    grade: string;
}): string {
    return [record.qcCategoryLabel, record.qcActionLabel].filter(Boolean).join(' → ') || record.grade.replace('_', ' ');
}
