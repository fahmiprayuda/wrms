import { describe, it, expect } from 'vitest';
import {
    canInspect,
    NORMAL_CHOICES,
    QC_REQUIRED_FIELDS,
    createInspectionSchema,
    describeChecks,
    destinationLabel,
    gradeFromChecks,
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
    const grade = (patch: Partial<QcChecks> = {}) => gradeFromChecks({ ...good, ...patch }, 2);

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
        expect(systemQuantityOf({ quantity: 2 }, [])).toBe(2);
        expect(systemQuantityOf({ quantity: 1 }, [{ systemQuantity: 2 }])).toBe(2);
        // Hasil QC sebelum Issue #89 tidak mencatat qty.
        expect(systemQuantityOf({ quantity: 3 }, [{ systemQuantity: null }])).toBe(3);
    });
});

describe('describeChecks', () => {
    it('menandai qty yang berbeda dari sistem', () => {
        const rows = describeChecks({ ...good, physicalQuantity: 1, systemQuantity: 2, expiryDate: null, serialNumbers: [] });
        expect(rows[0]).toEqual({ label: 'Qty fisik', value: '1 pcs (sistem 2)' });
        expect(rows).toContainEqual({ label: 'Kondisi barang', value: 'Bagus' });
        expect(rows).toHaveLength(8);
    });

    it('menulis tanggal expired setelah jenis barang', () => {
        // Prisma mengirim Date, API mengirim teks ISO.
        for (const expiryDate of [new Date('2027-05-12'), '2027-05-12T00:00:00.000Z']) {
            const rows = describeChecks({ ...good, goodsType: 'CG', systemQuantity: 2, expiryDate, serialNumbers: [] });
            expect(rows[2]).toEqual({ label: 'Jenis barang', value: 'CG' });
            expect(rows[3]).toEqual({ label: 'Tanggal expired', value: '12 Mei 2027' });
        }
    });

    it('menulis semua SN / IMEI setelah jenis barang', () => {
        const rows = describeChecks({ ...good, systemQuantity: 2, expiryDate: null, serialNumbers: ['356789012345671', 'SN-01'] });
        expect(rows[3]).toEqual({ label: 'SN / IMEI', value: '356789012345671, SN-01' });
    });

    it('hasil lama hanya menampilkan yang pernah dicatat', () => {
        const old = {
            matchesSystem: null, physicalQuantity: null, systemQuantity: null, goodsType: null,
            itemDamaged: null, functionCheck: null, isComplete: null, sealIntact: false, matchesDescription: true,
            expiryDate: null, serialNumbers: [],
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
    expect(gradeFromChecks({ ...good, ...NORMAL_CHOICES }, 2)).toBe('GRADE_A');
});
