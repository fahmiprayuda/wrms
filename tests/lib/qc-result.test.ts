import { describe, it, expect } from 'vitest';
import { containsPattern, currentItemsFirst, parseInspectedRange, qcEditLock, type QcEditState } from '@/lib/qc-result';

const at = new Date('2026-12-24T03:00:00Z');
const base: QcEditState = {
    packingStatus: 'NOT_APPLICABLE',
    packerHandoverManifestId: null,
    outboundReleasedAt: null,
    investigation: null,
    scHandover: { warehouseHandoverAt: null, warehouseReceivedAt: null, scValidationStatus: 'PENDING' },
};
const handed = { warehouseHandoverAt: at, warehouseReceivedAt: null, scValidationStatus: 'PENDING' };
const received = { ...handed, warehouseReceivedAt: at, scValidationStatus: 'MATCHED' };

describe('qcEditLock', () => {
    it('terbuka sebelum diserahkan ke SC atau Packer', () => {
        expect(qcEditLock(base)).toBeNull();
        expect(qcEditLock({ ...base, packingStatus: 'PENDING_PACKING' })).toBeNull();
    });

    it('terkunci sejak diserahkan ke SC, kecuali sedang selisih', () => {
        expect(qcEditLock({ ...base, scHandover: handed })).toMatch(/menunggu checklist/);
        expect(qcEditLock({ ...base, scHandover: { ...handed, scValidationStatus: 'DISCREPANCY' } })).toBeNull();
        expect(qcEditLock({ ...base, scHandover: received })).toMatch(/QC Ulang/);
        expect(qcEditLock({ ...base, scHandover: { ...received, scValidationStatus: 'RESOLVED' } })).toMatch(/QC Ulang/);
    });

    it('barang ship-out tidak terkunci karena barang lain di RMA yang sama sudah diserahkan ke SC', () => {
        expect(qcEditLock({ ...base, packingStatus: 'PENDING_PACKING', scHandover: received })).toBeNull();
    });

    it('terkunci di manifest Packer dan setelah keluar gudang', () => {
        expect(qcEditLock({ ...base, packingStatus: 'READY_TO_PACK', packerHandoverManifestId: 'm' })).toMatch(/Packer/);
        expect(qcEditLock({ ...base, outboundReleasedAt: at })).toMatch(/keluar gudang/);
    });

    it('investigasi hanya membuka edit untuk salah input Action', () => {
        const investigation = { status: 'OPEN' as const, rootCause: null };
        expect(qcEditLock({ ...base, investigation })).toMatch(/diinvestigasi/);
        expect(qcEditLock({ ...base, scHandover: received, investigation: { ...investigation, rootCause: 'QC_INPUT_ERROR' } })).toBeNull();
        expect(qcEditLock({ ...base, investigation: { status: 'CLOSED_LOST', rootCause: 'NOT_FOUND' } })).toMatch(/BAC/);
    });

    it('barang QC ulang yang sedang dicari terkunci', () => {
        const investigation = { status: 'OPEN' as const, rootCause: null };
        expect(qcEditLock({ ...base, investigation: { ...investigation, source: 'PICKING' } })).toMatch(/sedang dicari/);
        expect(qcEditLock({ ...base, investigation: { ...investigation, source: 'RE_QC' } })).toMatch(/sedang dicari/);
    });
});

describe('pencarian hasil QC', () => {
    it('memakai batas hari WIB, sisi kosong tidak dibatasi', () => {
        expect(parseInspectedRange('2026-12-24', '2026-12-24')).toEqual({
            gte: new Date('2026-12-23T17:00:00Z'),
            lt: new Date('2026-12-24T17:00:00Z'),
        });
        expect(parseInspectedRange('', '')).toEqual({});
        expect(() => parseInspectedRange('2026-12-25', '2026-12-24')).toThrow(/Tanggal awal/);
        expect(() => parseInspectedRange('24/12/2026', '')).toThrow(/YYYY-MM-DD/);
    });

    it('memperlakukan % dan _ sebagai teks biasa', () => {
        expect(containsPattern('50%_A\\')).toBe('%50\\%\\_A\\\\%');
    });
});

describe('currentItemsFirst', () => {
    it('menaruh barang yang sudah digantikan atau disatukan di akhir', () => {
        const item = (id: string, previousItemId: string | null = null, mergedIntoId: string | null = null) => ({ id, previousItemId, mergedIntoId });
        const items = [item('lama'), item('disatukan', null, 'lain'), item('baru', 'lama'), item('lain')];
        expect(currentItemsFirst(items).map((i) => i.id)).toEqual(['baru', 'lain', 'lama', 'disatukan']);
    });
});
