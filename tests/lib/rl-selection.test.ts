import { describe, expect, it } from 'vitest';
import { buildInstructions, emptyDetails, isAllSelected, parseStockView, removeItems, toggleAll, toggleItem } from '@/lib/rl-selection';

const row = (n: number, over: object = {}) => ({
    returnItemId: `i${n}`, rmaNumber: `RMA${n}`, ineligibleReason: null as string | null, box: null as { id: string; rmaNumbers: string[] } | null, ...over,
});
const box = { id: 'b1', rmaNumbers: ['RMA2', 'RMA3'] };
const rows = [row(1), row(2, { box }), row(3, { box }), row(4, { ineligibleReason: 'Sudah punya tiket instruksi aktif.' })];
const ids = (selected: ReadonlyMap<string, unknown>) => [...selected.keys()];

describe('memilih barang dari stok (Issue #141)', () => {
    it('mencentang dan melepas satu RMA membawa seluruh isi box-nya', () => {
        const selected = toggleItem(new Map(), rows[1], rows);
        expect(ids(selected)).toEqual(['i2', 'i3']);
        expect(ids(toggleItem(selected, rows[2], rows))).toEqual([]);
    });

    it('pilihan dari filter lain tetap ada, termasuk saat isi box dilepas dari baris yang dimuat ulang', () => {
        const other = new Map([['x', row(9, { returnItemId: 'x' })]]);
        const selected = toggleItem(other, rows[1], rows);
        expect(ids(selected)).toEqual(['x', 'i2', 'i3']);
        expect(ids(toggleItem(selected, { ...rows[1] }, [{ ...rows[1] }]))).toEqual(['x']);
    });

    it('pilih semua melewati yang tidak bisa diberi instruksi, dan ditekan lagi melepas yang tampil saja', () => {
        const other = new Map([['x', row(9, { returnItemId: 'x' })]]);
        const all = toggleAll(other, rows);
        expect(ids(all)).toEqual(['x', 'i1', 'i2', 'i3']);
        expect(isAllSelected(all, rows)).toBe(true);
        expect(ids(toggleAll(all, rows))).toEqual(['x']);
        expect(isAllSelected(new Map(), [rows[3]])).toBe(false);
    });

    it('mengeluarkan barang tanpa box tidak menyentuh yang lain', () => {
        expect(ids(removeItems(toggleAll(new Map(), rows), [rows[0]]))).toEqual(['i2', 'i3']);
    });

    it('filter dari URL yang tidak dikenal, atau area transit, kembali ke semua stok', () => {
        expect(['KEEP_LOG', 'URGENT', 'ALL', '', 'QC_AREA', 'toString'].map(parseStockView)).toEqual(['KEEP_LOG', 'URGENT', 'ALL', 'ALL', 'ALL', 'ALL']);
    });
});

describe('instruksi dari Preview (Issue #141)', () => {
    const filled = { ...emptyDetails, destinationName: 'Toko A', scheduledDate: '2027-01-05', logisticsPartner: 'JNE', destinationBinCode: 'KLG-01', reason: 'Cek ulang' };

    it('AWB keluar mengikuti barangnya masing-masing', () => {
        expect(buildInstructions([rows[0], rows[1]], filled, { i1: 'AWB-1' }).map((i) => [i.returnItemId, i.outboundAwb, i.destinationName])).toEqual([
            ['i1', 'AWB-1', 'Toko A'],
            ['i2', '', 'Toko A'],
        ]);
    });

    it('isian milik jenis lain tidak ikut terkirim setelah jenisnya diganti', () => {
        expect(buildInstructions([rows[0]], { ...filled, type: 'RE_QC' }, { i1: 'AWB-1' })).toEqual([{ returnItemId: 'i1', type: 'RE_QC', reason: 'Cek ulang' }]);
        expect(buildInstructions([rows[0]], { ...filled, type: 'RELOCATION' }, {})).toEqual([
            { returnItemId: 'i1', type: 'RELOCATION', reason: 'Cek ulang', destinationBinCode: 'KLG-01' },
        ]);
    });
});
