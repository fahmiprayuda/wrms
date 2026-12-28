import { describe, expect, it } from 'vitest';
import { arrivalLabel, itemOfForm, qcFormName, recordOfForm } from '@/lib/qc-form-name';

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

    it('QC ulang menilai barang di tiketnya, kedatangan menilai barang utama', () => {
        const items = [{ id: 'i1' }, { id: 'i2' }];
        expect(itemOfForm(items, round(1, 'i2'))).toEqual({ id: 'i2' });
        expect(itemOfForm(items, extra)).toEqual({ id: 'i1' });
        expect(itemOfForm(items, null)).toEqual({ id: 'i1' });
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
