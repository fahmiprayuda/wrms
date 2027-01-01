/** Aturan form QC: hasil cek, tujuan barang, dan grade (Issue #89). Murni, aman di client. */
import { z } from 'zod';
import { PACKAGE_CONTENT_LABELS, PACKAGE_CONTENTS, type PackageContent } from '@/lib/package-content';
import { pcsGap, pcsText, type ItemPcs } from '@/lib/units';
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

export const EXPIRY_DATE_RANGE = { min: '2000-01-01', max: '2099-12-31' };
export const MAX_SERIAL_NUMBERS = 100;
export const SERIAL_NUMBER_MAX_LENGTH = 64;

/** SN dan IMEI dicatat dalam satu daftar. Formatnya tidak diperiksa karena SN berbeda-beda per merek. */
const serialNumbersSchema = z
    .array(
        z.string().trim().max(SERIAL_NUMBER_MAX_LENGTH, `SN / IMEI maksimal ${SERIAL_NUMBER_MAX_LENGTH} karakter.`),
        'SN / IMEI tidak valid.'
    )
    .transform((codes) => codes.filter(Boolean))
    .superRefine((codes, ctx) => {
        if (codes.length > MAX_SERIAL_NUMBERS) ctx.addIssue(`SN / IMEI maksimal ${MAX_SERIAL_NUMBERS} kode.`);
        const twice = codes.find((code, i) => codes.findIndex((c) => c.toUpperCase() === code.toUpperCase()) !== i);
        if (twice) ctx.addIssue(`SN / IMEI ${twice} diisi dua kali.`);
    });

const wholeNumber = (name: string, min: number, max: number) =>
    z
        .number(`${name} harus berupa angka.`)
        .int(`${name} harus bilangan bulat.`)
        .min(min, `${name} minimal ${min}.`)
        .max(max, `${name} maksimal ${max}.`);

/** Isi yang kurang selalu berarti Kelengkapan "Kurang", apa pun jawaban petugasnya. */
export const isPcsShort = (physicalQuantity: number, pcs: ItemPcs) => pcsGap({ ...pcs, quantity: physicalQuantity }) < 0;

/** Diperiksa walaupun isian lain belum lengkap, supaya pesannya langsung muncul di form. */
const pcsRule = (field: 'pcsPerQty' | 'physicalPcs', message: string) => ({
    path: [field],
    message,
    when: ({ value }: { value: unknown }) => typeof value === 'object' && value !== null,
});

export const createInspectionSchema = z.object({
    returnItemId: z.string('Barang wajib dipilih.').min(1, 'Barang wajib dipilih.'),
    shipmentId: z.string().nullish(),
    /** Wajib untuk barang dari paket susulan; diperiksa lewat `packageContentProblem` (Issue #139). */
    packageContent: z.enum(PACKAGE_CONTENTS, 'Isi paket tidak dikenal.').nullish(),
    checks: qcChecksSchema,
    pcsPerQty: wholeNumber('Isi per qty', 2, 9999).nullish(),
    physicalPcs: wholeNumber('Total pcs fisik', 1, 999_999).nullish(),
    expiryDate: z.iso
        .date('Tanggal expired tidak valid.')
        // Tahun yang diketik dua angka terbaca sebagai 0026.
        .refine((d) => d >= EXPIRY_DATE_RANGE.min && d <= EXPIRY_DATE_RANGE.max, 'Tahun expired harus 2000–2099.')
        .nullish(),
    serialNumbers: serialNumbersSchema.optional(),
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
    /** Kedatangan lain yang disebut di form QC ulang, supaya tidak ada barang yang disatukan tanpa ikut dihitung (Issue #135). */
    includedArrivalIds: z.array(z.string().min(1)).max(100).optional().default([]),
})
    .refine((v) => v.pcsPerQty != null || v.physicalPcs == null, pcsRule('pcsPerQty', 'Isi per qty wajib diisi.'))
    .refine((v) => v.physicalPcs != null || v.pcsPerQty == null, pcsRule('physicalPcs', 'Total pcs fisik wajib diisi.'))
    .refine(
        (v) => v.physicalPcs == null || !(v.physicalPcs < v.checks?.physicalQuantity),
        pcsRule('physicalPcs', 'Total pcs fisik tidak boleh lebih kecil dari qty fisik.')
    )
    .transform((v) => {
        const pcs = { pcsPerQty: v.pcsPerQty ?? null, physicalPcs: v.physicalPcs ?? null };
        return {
            ...v,
            ...pcs,
            checks: { ...v.checks, isComplete: v.checks.isComplete && !isPcsShort(v.checks.physicalQuantity, pcs) },
            // Expired hanya untuk CG dan SN / IMEI hanya untuk NCG. Isian yang tertinggal setelah jenis barang diganti dibuang.
            expiryDate: v.checks.goodsType === 'CG' && v.expiryDate ? new Date(v.expiryDate) : null,
            serialNumbers: (v.checks.goodsType === 'NCG' && v.serialNumbers) || [],
        };
    });
export type CreateInspectionInput = z.infer<typeof createInspectionSchema>;

/** Isian form QC yang belum lengkap, disimpan sebagai draft di browser (Issue #97). */
export const qcDraftSchema = z.object({
    choices: qcChecksSchema.omit({ physicalQuantity: true }).partial(),
    quantity: z.string(),
    // Draft dari sebelum Issue #139 belum punya isian ini.
    packageContent: z.enum(PACKAGE_CONTENTS).nullable().default(null),
    // Draft dari sebelum Issue #115 belum punya isian ini.
    pcsPerQty: z.string().default(''),
    physicalPcs: z.string().default(''),
    expiryDate: z.string(),
    serialNumbers: z.array(z.string()),
    notes: z.string(),
    photoUrls: z.array(z.string()),
    destination: qcDestinationSchema.nullable(),
});
export type QcDraft = z.infer<typeof qcDraftSchema>;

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

/** Isian wajib di form QC, urut dari atas ke bawah. Kuncinya sama dengan kunci pesan validasi di form. */
export const QC_REQUIRED_FIELDS: { key: string; label: string }[] = [
    { key: 'physicalQuantity', label: 'Qty fisik' },
    ...QC_CHECK_FIELDS.map(({ key, label }) => ({ key, label })),
    { key: 'notes', label: 'Catatan' },
    { key: 'photoUrls', label: 'Foto' },
    { key: 'destination', label: 'Tujuan barang' },
];

/** Isian wajib tambahan untuk barang dari paket susulan (Issue #139). */
export const PACKAGE_CONTENT_FIELD = { key: 'packageContent', label: 'Isi paket' } as const;

/** Form ini menanyakan Isi paket: paket susulan yang belum punya barang, atau barang yang dulu datang lewat paket susulan. */
export const asksPackageContent = (
    item: { packageContent: PackageContent | null } | null | undefined,
    shipment: { shipmentType: string } | null | undefined
) => (item ? item.packageContent !== null : shipment?.shipmentType === 'SUPPLEMENTARY');

export const packageContentProblem = (asked: boolean, content: PackageContent | null | undefined) =>
    asked && !content ? 'Isi paket belum dipilih.' : null;

/** Wajib bila salah satunya diisi. */
export const QC_PCS_FIELDS: { key: keyof ItemPcs; label: string }[] = [
    { key: 'pcsPerQty', label: 'Isi per qty' },
    { key: 'physicalPcs', label: 'Total pcs fisik' },
];

/**
 * Jawaban tombol "Isi semua normal". Jenis barang dan alasan customer sengaja tidak ada: barang yang diklaim
 * mati tetapi ternyata normal justru berarti tidak sesuai alasan customer.
 */
export const NORMAL_CHOICES = {
    matchesSystem: true,
    sealIntact: true,
    itemDamaged: false,
    functionCheck: 'NORMAL',
    isComplete: true,
} as const satisfies Partial<QcChecks>;

/** Hasil cek yang tersimpan. Kolomnya null untuk hasil QC sebelum Issue #89. */
export type StoredChecks = { [K in keyof QcChecks]: QcChecks[K] | null } & ItemPcs & {
    systemQuantity: number | null;
    packageContent: PackageContent | null;
    expiryDate: string | Date | null;
    serialNumbers: string[];
};

/** Tanggal expired tidak punya jam dan disimpan sebagai 00:00 UTC. */
const expiryText = (date: string | Date) =>
    new Date(date).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Baris hasil cek untuk detail dan slip. Hasil lama hanya menampilkan yang memang pernah dicatat. */
export function describeChecks(record: StoredChecks): { label: string; value: string }[] {
    const content = record.packageContent ? [{ label: 'Isi paket', value: PACKAGE_CONTENT_LABELS[record.packageContent] }] : [];
    const rows = QC_CHECK_FIELDS.flatMap(({ key, label, options }) => {
        const option = options.find((o) => o.value === record[key]);
        const checked = option ? [{ label, value: option.label }] : [];
        if (key !== 'goodsType') return checked;
        return [
            ...checked,
            ...(record.expiryDate ? [{ label: 'Tanggal expired', value: expiryText(record.expiryDate) }] : []),
            ...(record.serialNumbers.length > 0 ? [{ label: 'SN / IMEI', value: record.serialNumbers.join(', ') }] : []),
        ];
    });
    if (record.physicalQuantity === null) return [...content, ...rows];
    const pcs = pcsText({ ...record, quantity: record.physicalQuantity });
    const differs = record.systemQuantity !== null && record.systemQuantity !== record.physicalQuantity;
    return [
        ...content,
        { label: 'Qty fisik', value: `${record.physicalQuantity} qty${differs ? ` (sistem ${record.systemQuantity})` : ''}` },
        ...(pcs ? [{ label: 'Isi (pcs)', value: `${pcs} · ${record.pcsPerQty} per qty` }] : []),
        ...rows,
    ];
}

/**
 * Qty menurut sistem. `ReturnItem.quantity` berisi qty fisik setelah QC pertama, jadi angka aslinya
 * dibaca dari hasil QC. `records` diurutkan dari yang terbaru. Paket susulan bisa berisi sebagian saja, jadi barangnya
 * tidak punya qty sistem (Issue #139).
 */
export function systemQuantityOf(
    item: { quantity: number; packageContent: PackageContent | null },
    records: { systemQuantity: number | null }[]
): number | null {
    if (item.packageContent) return null;
    return records.find((r) => r.systemQuantity !== null)?.systemQuantity ?? item.quantity;
}

/** Grade hanya bergantung pada hasil cek. Storage bebas dipilih QC, jadi tidak ikut menentukan. */
export function gradeFromChecks(checks: QcChecks, systemQuantity: number | null, pcs: ItemPcs): InspectionGrade {
    const faulty = checks.functionCheck === 'FAULTY';
    if (checks.itemDamaged && faulty) return InspectionGrade.GRADE_D;
    if (checks.itemDamaged || faulty) return InspectionGrade.GRADE_C;
    const flawless =
        checks.matchesSystem &&
        checks.isComplete &&
        checks.sealIntact &&
        (systemQuantity === null || checks.physicalQuantity === systemQuantity) &&
        pcsGap({ ...pcs, quantity: checks.physicalQuantity }) === 0;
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
