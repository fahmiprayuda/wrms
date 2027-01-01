import { describe, it, expect } from 'vitest';
import {
    canInspect,
    NORMAL_CHOICES,
    QC_REQUIRED_FIELDS,
    asksPackageContent,
    createInspectionSchema,
    describeChecks,
    qcDraftSchema,
    destinationLabel,
    gradeFromChecks,
    packageContentProblem,
    systemQuantityOf,
    type QcChecks,
} from '@/lib/qc-form';
import { errorMessage } from '@/lib/error-message';

const good: QcChecks = {
    matchesSystem: true,
    physicalQuantity: 2,
    goodsType: 'NCG',
    sealIntact: true,
    itemDamaged: false,
    functionCheck: 'NORMAL',
    isComplete: true,
    matchesDescription: true,
};
const noPcs = { pcsPerQty: null, physicalPcs: null };
const input = {
    returnItemId: 'i1',
    checks: good,
    notes: 'Warna beda.',
    photoUrls: ['/uploads/qc/a.jpg'],
    destination: { type: 'STORAGE', categoryCode: 'KEEP_WH' },
};
const firstError = (patch: object) => {
    const result = createInspectionSchema.safeParse({ ...input, ...patch });
    return result.success ? null : errorMessage(result.error, '');
};

describe('createInspectionSchema', () => {
    it('menerima barang disimpan dan barang ke Packer', () => {
        expect(firstError({})).toBeNull();
        expect(firstError({ destination: { type: 'SHIP_OUT', actionCode: 'RETURN_TO_MP' } })).toBeNull();
    });

    it.each(Object.keys(good))('menolak hasil cek tanpa %s', (key) => {
        for (const value of [undefined, null]) {
            expect(firstError({ checks: { ...good, [key]: value } })).toMatch(/belum dipilih|wajib diisi/);
        }
    });

    it('menolak catatan, foto, atau tujuan yang kosong dengan pesan yang bisa dibaca', () => {
        expect(firstError({ notes: '  ' })).toBe('Catatan wajib diisi.');
        expect(firstError({ photoUrls: [] })).toBe('Lampirkan minimal 1 foto.');
        expect(firstError({ photoUrls: undefined })).toBe('Lampirkan minimal 1 foto.');
        expect(firstError({ checks: undefined })).toBe('Hasil cek wajib diisi.');
        expect(firstError({ destination: null })).toBe('Tujuan barang belum dipilih.');
        expect(firstError({ destination: { type: 'STORAGE' } })).toBe('Storage belum dipilih.');
        // Action lama untuk barang yang disimpan tidak berlaku lagi.
        expect(firstError({ destination: { type: 'SHIP_OUT', actionCode: 'DESTROY_SCRAP' } })).toBe('Pilih Send MP atau Send Cust.');
    });

    it('membatasi qty fisik 1–9999 bilangan bulat', () => {
        for (const physicalQuantity of [0, -1, 1.5, 10_000, NaN]) {
            expect(firstError({ checks: { ...good, physicalQuantity } })).toContain('Qty fisik');
        }
    });

    it('membuang grade kiriman client', () => {
        expect(createInspectionSchema.parse({ ...input, grade: 'GRADE_A' })).not.toHaveProperty('grade');
    });

    it('menyimpan tanggal expired hanya untuk CG', () => {
        const expiry = (goodsType: string, expiryDate?: string | null) =>
            createInspectionSchema.parse({ ...input, checks: { ...good, goodsType }, expiryDate }).expiryDate;
        expect(expiry('CG', '2027-05-12')).toEqual(new Date('2027-05-12T00:00:00Z'));
        expect(expiry('CG', '2020-02-29')).not.toBeNull();
        expect(expiry('CG')).toBeNull();
        expect(expiry('CG', null)).toBeNull();
        expect(expiry('NCG', '2027-05-12')).toBeNull();
    });

    it('menyimpan SN / IMEI hanya untuk NCG dan membuang baris kosong', () => {
        const serials = (goodsType: string, serialNumbers?: string[]) =>
            createInspectionSchema.parse({ ...input, checks: { ...good, goodsType }, serialNumbers }).serialNumbers;
        expect(serials('NCG', [' 356789012345671 ', '', 'SN-01', '  '])).toEqual(['356789012345671', 'SN-01']);
        expect(serials('NCG', [])).toEqual([]);
        expect(serials('NCG')).toEqual([]);
        expect(serials('CG', ['SN-01'])).toEqual([]);
    });

    it('menolak SN / IMEI yang dobel, terlalu panjang, atau terlalu banyak', () => {
        expect(firstError({ serialNumbers: ['SN-01', 'SN-02', 'sn-01 '] })).toBe('SN / IMEI sn-01 diisi dua kali.');
        expect(firstError({ serialNumbers: ['x'.repeat(65)] })).toBe('SN / IMEI maksimal 64 karakter.');
        expect(firstError({ serialNumbers: Array.from({ length: 101 }, (_, i) => `SN-${i}`) })).toBe('SN / IMEI maksimal 100 kode.');
        expect(firstError({ serialNumbers: 'SN-01' })).toBe('SN / IMEI tidak valid.');
    });

    it('menolak tanggal expired yang salah ketik', () => {
        for (const expiryDate of ['2027-02-30', '12-05-2027', '2027-05']) {
            expect(firstError({ expiryDate })).toBe('Tanggal expired tidak valid.');
        }
        expect(firstError({ expiryDate: '0026-05-12' })).toBe('Tahun expired harus 2000–2099.');
    });
});

describe('gradeFromChecks', () => {
    const grade = (patch: Partial<QcChecks> = {}) => gradeFromChecks({ ...good, ...patch }, 2, noPcs);

    it('mengikuti kondisi terburuk', () => {
        expect(grade()).toBe('GRADE_A');
        expect(grade({ functionCheck: 'NOT_TESTED' })).toBe('GRADE_A');
        for (const patch of [{ matchesSystem: false }, { isComplete: false }, { sealIntact: false }, { physicalQuantity: 1 }, { physicalQuantity: 3 }]) {
            expect(grade(patch)).toBe('GRADE_B');
        }
        expect(grade({ itemDamaged: true, isComplete: false })).toBe('GRADE_C');
        expect(grade({ functionCheck: 'FAULTY' })).toBe('GRADE_C');
        expect(grade({ itemDamaged: true, functionCheck: 'FAULTY' })).toBe('GRADE_D');
    });

    it('alasan customer yang tidak cocok tidak menurunkan grade', () => {
        expect(grade({ matchesDescription: false })).toBe('GRADE_A');
    });
});

describe('systemQuantityOf', () => {
    it('memakai qty sistem dari hasil QC karena qty barang sudah dikoreksi', () => {
        const item = (quantity: number) => ({ quantity, packageContent: null });
        expect(systemQuantityOf(item(2), [])).toBe(2);
        expect(systemQuantityOf(item(1), [{ systemQuantity: 2 }])).toBe(2);
        // Hasil QC sebelum Issue #89 tidak mencatat qty.
        expect(systemQuantityOf(item(3), [{ systemQuantity: null }])).toBe(3);
    });

    it('barang dari paket susulan tidak dibandingkan dengan sistem (Issue #139)', () => {
        expect(systemQuantityOf({ quantity: 1, packageContent: 'ACCESSORY' }, [{ systemQuantity: null }])).toBeNull();
        expect(gradeFromChecks({ ...good, physicalQuantity: 1 }, null, noPcs)).toBe('GRADE_A');
        expect(gradeFromChecks({ ...good, physicalQuantity: 1, isComplete: false }, null, noPcs)).toBe('GRADE_B');
    });
});

describe('Isi paket (Issue #139)', () => {
    const supplementary = { shipmentType: 'SUPPLEMENTARY' };

    it('wajib untuk paket susulan, tidak ditanyakan untuk kedatangan lain dan data lama', () => {
        expect(asksPackageContent(undefined, supplementary)).toBe(true);
        expect(asksPackageContent({ packageContent: 'OTHER' }, supplementary)).toBe(true);
        // QC ulang barang dari paket susulan tetap menanyakannya.
        expect(asksPackageContent({ packageContent: 'ACCESSORY' }, { shipmentType: 'RE_QC' })).toBe(true);
        expect(asksPackageContent({ packageContent: null }, { shipmentType: 'MAIN' })).toBe(false);
        expect(asksPackageContent({ packageContent: null }, supplementary)).toBe(false);
        expect(packageContentProblem(true, null)).toBe('Isi paket belum dipilih.');
        expect(packageContentProblem(true, 'ACCESSORY')).toBeNull();
        expect(packageContentProblem(false, null)).toBeNull();
    });

    it('tertulis di hasil QC', () => {
        const rows = describeChecks({ ...good, ...noPcs, packageContent: 'ACCESSORY', systemQuantity: null, expiryDate: null, serialNumbers: [] });
        expect(rows.slice(0, 2)).toEqual([{ label: 'Isi paket', value: 'Kelengkapan' }, { label: 'Qty fisik', value: `${good.physicalQuantity} qty` }]);
    });
});

describe('describeChecks', () => {
    it('menandai qty yang berbeda dari sistem', () => {
        const rows = describeChecks({ ...good, ...noPcs, packageContent: null, physicalQuantity: 1, systemQuantity: 2, expiryDate: null, serialNumbers: [] });
        expect(rows[0]).toEqual({ label: 'Qty fisik', value: '1 qty (sistem 2)' });
        expect(rows).toContainEqual({ label: 'Kondisi barang', value: 'Bagus' });
        expect(rows).toHaveLength(8);
    });

    it('menulis tanggal expired setelah jenis barang', () => {
        // Prisma mengirim Date, API mengirim teks ISO.
        for (const expiryDate of [new Date('2027-05-12'), '2027-05-12T00:00:00.000Z']) {
            const rows = describeChecks({ ...good, ...noPcs, packageContent: null, goodsType: 'CG', systemQuantity: 2, expiryDate, serialNumbers: [] });
            expect(rows[2]).toEqual({ label: 'Jenis barang', value: 'CG' });
            expect(rows[3]).toEqual({ label: 'Tanggal expired', value: '12 Mei 2027' });
        }
    });

    it('menulis semua SN / IMEI setelah jenis barang', () => {
        const rows = describeChecks({ ...good, ...noPcs, packageContent: null, systemQuantity: 2, expiryDate: null, serialNumbers: ['356789012345671', 'SN-01'] });
        expect(rows[3]).toEqual({ label: 'SN / IMEI', value: '356789012345671, SN-01' });
    });

    it('hasil lama hanya menampilkan yang pernah dicatat', () => {
        const old = {
            matchesSystem: null, physicalQuantity: null, systemQuantity: null, goodsType: null,
            itemDamaged: null, functionCheck: null, isComplete: null, sealIntact: false, matchesDescription: true,
            expiryDate: null, serialNumbers: [], packageContent: null, ...noPcs,
        };
        expect(describeChecks(old)).toEqual([
            { label: 'Kemasan / segel', value: 'Terbuka / rusak' },
            { label: 'Sesuai alasan customer', value: 'Ya' },
        ]);
    });
});

it('destinationLabel menulis tujuan baru maupun pasangan kategori dan action lama', () => {
    const grade = 'GRADE_A';
    expect(destinationLabel({ grade, qcCategoryLabel: 'BKP', qcActionLabel: null })).toBe('BKP');
    expect(destinationLabel({ grade, qcCategoryLabel: null, qcActionLabel: 'Send MP' })).toBe('Send MP');
    expect(destinationLabel({ grade, qcCategoryLabel: 'Keep WH', qcActionLabel: 'Kembali ke Gudang' })).toBe('Keep WH → Kembali ke Gudang');
    expect(destinationLabel({ grade })).toBe('GRADE A');
});

it('hanya peran pemeriksa QC yang bisa menyimpan hasil QC', () => {
    expect(['QC_INSPECTOR', 'WAREHOUSE_LEAD', 'SUPER_ADMIN'].every(canInspect)).toBe(true);
    expect(['OPERATOR', 'REVERSE_LOGISTIC', undefined, null].some(canInspect)).toBe(false);
});

it('setiap isian wajib di form memang ditolak server bila kosong', () => {
    const issues = createInspectionSchema.safeParse({ returnItemId: 'i1', checks: {} }).error!.issues;
    const rejected = issues.map((i) => String(i.path[0] === 'checks' ? i.path[1] : i.path[0]));
    expect(QC_REQUIRED_FIELDS.map((f) => f.key).sort()).toEqual([...new Set(rejected)].sort());
});

it('jawaban Isi semua normal menghasilkan Grade A', () => {
    expect(gradeFromChecks({ ...good, ...NORMAL_CHOICES }, 2, noPcs)).toBe('GRADE_A');
});

describe('isi per qty (Issue #115)', () => {
    /** Qty fisik di `good` adalah 2, jadi 12 pcs per qty berarti 24 pcs. */
    const parse = (patch: Record<string, unknown>) => createInspectionSchema.safeParse({ ...input, ...patch });
    const errorsOf = (patch: Record<string, unknown>) => parse(patch).error?.issues.map((i) => `${i.path.join('.')}: ${i.message}`) ?? [];

    it('boleh kosong, dan dua isian saling mewajibkan', () => {
        expect(parse({}).data).toMatchObject({ pcsPerQty: null, physicalPcs: null });
        expect(parse({ pcsPerQty: null, physicalPcs: null }).success).toBe(true);
        expect(parse({ pcsPerQty: 12, physicalPcs: 24 }).data).toMatchObject({ pcsPerQty: 12, physicalPcs: 24 });
        expect(errorsOf({ pcsPerQty: 12 })).toEqual(['physicalPcs: Total pcs fisik wajib diisi.']);
        expect(errorsOf({ physicalPcs: 24 })).toEqual(['pcsPerQty: Isi per qty wajib diisi.']);
    });

    it('menolak angka yang tidak masuk akal', () => {
        expect(errorsOf({ pcsPerQty: 1, physicalPcs: 2 })).toEqual(['pcsPerQty: Isi per qty minimal 2.']);
        expect(errorsOf({ pcsPerQty: 12.5, physicalPcs: 24 })).toEqual(['pcsPerQty: Isi per qty harus bilangan bulat.']);
        expect(errorsOf({ pcsPerQty: 12, physicalPcs: 1 })).toEqual(['physicalPcs: Total pcs fisik tidak boleh lebih kecil dari qty fisik.']);
        expect(errorsOf({ pcsPerQty: 12, physicalPcs: 0 })).toContain('physicalPcs: Total pcs fisik minimal 1.');
    });

    it('tetap diperiksa saat isian lain belum lengkap, dan input kosong tidak merusak pemeriksaan', () => {
        const errors = createInspectionSchema.safeParse({ checks: {}, pcsPerQty: 12 }).error!.issues.map((i) => i.path[0]);
        expect(errors).toContain('physicalPcs');
        for (const broken of [null, undefined, 'x', []]) expect(createInspectionSchema.safeParse(broken).success).toBe(false);
    });

    it('isi yang kurang selalu tersimpan sebagai Kurang', () => {
        expect(parse({ pcsPerQty: 12, physicalPcs: 18 }).data?.checks.isComplete).toBe(false);
        expect(parse({ pcsPerQty: 12, physicalPcs: 24 }).data?.checks.isComplete).toBe(true);
        expect(parse({ pcsPerQty: 12, physicalPcs: 26 }).data?.checks.isComplete).toBe(true);
    });

    it('isi yang kurang atau lebih tidak menghasilkan Grade A', () => {
        const grade = (physicalPcs: number) => gradeFromChecks(good, 2, { pcsPerQty: 12, physicalPcs });
        expect([grade(24), grade(18), grade(26)]).toEqual(['GRADE_A', 'GRADE_B', 'GRADE_B']);
    });

    it('ditulis setelah qty di hasil cek', () => {
        const rows = describeChecks({ ...good, packageContent: null, pcsPerQty: 12, physicalPcs: 18, systemQuantity: 2, expiryDate: null, serialNumbers: [] });
        expect(rows.slice(0, 2)).toEqual([
            { label: 'Qty fisik', value: '2 qty' },
            { label: 'Isi (pcs)', value: '18/24 pcs · 12 per qty' },
        ]);
    });

    it('draft dari sebelum fitur ini tetap bisa dibuka', () => {
        const old = { choices: {}, quantity: '1', expiryDate: '', serialNumbers: [], notes: 'Dus penyok.', photoUrls: [], destination: null };
        expect(qcDraftSchema.parse(old)).toMatchObject({ notes: 'Dus penyok.', pcsPerQty: '', physicalPcs: '' });
    });
});
