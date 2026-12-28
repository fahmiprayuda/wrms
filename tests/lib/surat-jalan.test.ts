import { describe, it, expect } from 'vitest';
import { countAt, isSuratJalanType, mergedRowSpans, suratJalanHref, wasOnScRoute } from '@/lib/surat-jalan';

const at = new Date('2026-12-24T05:00:00Z');
const earlier = new Date('2026-12-24T04:00:00Z');
const later = new Date('2026-12-24T06:00:00Z');
const item = { createdAt: earlier, outboundReleasedAt: null, packerHandoverAt: null, shipOutDecidedAt: [] as Date[] };

describe('surat jalan', () => {
    it('cetak ulang QC → SC tidak berubah walaupun barang kemudian berpindah', () => {
        expect(wasOnScRoute(item, at)).toBe(true);
        expect(wasOnScRoute({ ...item, packerHandoverAt: later, outboundReleasedAt: later, shipOutDecidedAt: [later] }, at)).toBe(true);
    });

    it('menyaring barang pengganti, barang yang sudah keluar, dan barang jalur Packer saat itu', () => {
        expect(wasOnScRoute({ ...item, createdAt: later }, at)).toBe(false);
        expect(wasOnScRoute({ ...item, outboundReleasedAt: earlier }, at)).toBe(false);
        expect(wasOnScRoute({ ...item, packerHandoverAt: earlier }, at)).toBe(false);
        expect(wasOnScRoute({ ...item, shipOutDecidedAt: [earlier] }, at)).toBe(false);
    });

    it('memakai qty dan isi saat diserahkan, bukan hasil QC yang diedit setelahnya', () => {
        const before = { inspectedAt: earlier, physicalQuantity: 1, pcsPerQty: 12, physicalPcs: 6 };
        const edited = { inspectedAt: later, physicalQuantity: 2, pcsPerQty: 12, physicalPcs: 24 };
        expect(countAt({ quantity: 2, inspectionRecords: [edited, before] }, at)).toEqual({ quantity: 1, pcsPerQty: 12, physicalPcs: 6 });
        // Hasil lama tidak mencatat qty, dan barang lama bisa belum punya hasil QC.
        const old = { inspectedAt: earlier, physicalQuantity: null, pcsPerQty: null, physicalPcs: null };
        for (const inspectionRecords of [[edited, old], [edited], []]) {
            expect(countAt({ quantity: 3, inspectionRecords }, at)).toEqual({ quantity: 3, pcsPerQty: null, physicalPcs: null });
        }
    });

    it('hanya menerima jenis surat jalan yang dikenal', () => {
        expect(isSuratJalanType('qc-ulang')).toBe(true);
        expect(isSuratJalanType('constructor')).toBe(false);
        expect(suratJalanHref('packer', 'abc')).toBe('/surat-jalan/packer/abc');
    });
});

describe('mergedRowSpans', () => {
    it('menggabungkan baris berurutan dengan box yang sama', () => {
        expect(mergedRowSpans([null, 'a', 'a', 'a', 'b', 'b', null])).toEqual([1, 3, 0, 0, 2, 0, 1]);
        expect(mergedRowSpans(['a', 'a'])).toEqual([2, 0]);
        expect(mergedRowSpans([null, null])).toEqual([1, 1]);
    });
});
