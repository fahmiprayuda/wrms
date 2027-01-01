import { describe, expect, it } from 'vitest';
import { arrivalLabel, itemOfForm, mainItemOf, qcFormName, recordOfForm } from '@/lib/qc-form-name';

const main = { id: 's1', shipmentType: 'MAIN', shipmentSeq: 1, reQcSeq: 0 };
const extra = { id: 's2', shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2, reQcSeq: 0 };
const round = (reQcSeq: number, returnItemId = 'i1') => ({ id: `r${reQcSeq}`, shipmentType: 'RE_QC', shipmentSeq: 1, reQcSeq, rlInstruction: { returnItemId } });

describe('nama form QC (Issue #113)', () => {
    it('QC ulang bernomor sendiri dan tidak menggeser nomor kedatangan', () => {
        expect([main, round(1), round(2), extra].map(qcFormName)).toEqual([
            'Form QC 1 (Main)',
            'Form QC 1 (QC Ulang)',
            'Form QC 2 (QC Ulang)',
            'Form QC 2 (Follow-up #2)',
        ]);
        expect(qcFormName(null)).toBe('Form QC 1 (Main)');
        expect(arrivalLabel(round(2))).toBe('QC Ulang 2');
    });

    it('QC ulang menilai barang di tiketnya, kedatangan menilai barang yang dibawanya (Issue #139)', () => {
        const first = { id: 'i1', arrivalId: null };
        const second = { id: 'i2', arrivalId: 's2' };
        expect(itemOfForm([second, first], round(1, 'i2'))).toBe(second);
        expect(itemOfForm([second, first], extra)).toBe(second);
        expect(itemOfForm([second, first], main)).toBe(first);
        expect(itemOfForm([second, first], null)).toBe(first);
        expect(mainItemOf([second, first])).toBe(first);
    });

    it('paket susulan yang belum dinilai belum punya barang', () => {
        const first = { id: 'i1', arrivalId: null, inspectionRecords: [{ shipmentId: 's1' }] };
        expect(itemOfForm([first], extra)).toBeUndefined();
        expect(itemOfForm([first, { id: 'i2', arrivalId: 's2' }], { ...extra, id: 's3' })).toBeUndefined();
        // Kedatangan lain selalu punya barang, termasuk data lama yang belum mencatat kedatangannya.
        expect(itemOfForm([first], { ...extra, shipmentType: 'RETURN_FROM_MP' })).toBe(first);
    });

    it('data lama: hasil susulan yang tercatat di barang pertama tetap dibuka dari formnya', () => {
        const old = { id: 'i1', arrivalId: null, inspectionRecords: [{ shipmentId: 's2' }, { shipmentId: 's1' }] };
        expect(itemOfForm([old], extra)).toBe(old);
    });

    it('memakai hasil terbaru milik form itu; hasil lama tanpa kedatangan milik form pertama', () => {
        const item = { inspectionRecords: [{ id: 'edit', shipmentId: 'r1' }, { id: 'awal', shipmentId: 'r1' }, { id: 'lama', shipmentId: null }] };
        expect(recordOfForm(item, round(1))?.id).toBe('edit');
        expect(recordOfForm(item, main)?.id).toBe('lama');
        expect(recordOfForm(item, round(2))).toBeNull();
        expect(recordOfForm(item, extra)).toBeNull();
        expect(recordOfForm(item)?.id).toBe('edit');
        expect(recordOfForm(undefined, main)).toBeNull();
    });
});
