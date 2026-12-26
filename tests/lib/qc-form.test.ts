import { describe, it, expect } from 'vitest';
import {
    canInspect,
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
        const rows = describeChecks({ ...good, physicalQuantity: 1, systemQuantity: 2 });
        expect(rows[0]).toEqual({ label: 'Qty fisik', value: '1 pcs (sistem 2)' });
        expect(rows).toContainEqual({ label: 'Kondisi barang', value: 'Bagus' });
        expect(rows).toHaveLength(8);
    });

    it('hasil lama hanya menampilkan yang pernah dicatat', () => {
        const old = {
            matchesSystem: null, physicalQuantity: null, systemQuantity: null, goodsType: null,
            itemDamaged: null, functionCheck: null, isComplete: null, sealIntact: false, matchesDescription: true,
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
