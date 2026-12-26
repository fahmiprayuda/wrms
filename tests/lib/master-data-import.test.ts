import { describe, it, expect } from 'vitest';
import { buildTemplateCsv, classifyImport, parseCsv, parseMasterImport, MASTER_IMPORT_HEADERS } from '@/lib/master-data-import';

const row = (over: Record<number, string> = {}) =>
    ['rma1', '', 'JNE0012345678901234', 'JNE', 'Budi', '', 'TD', '', '', 'SKU-1', 'Kipas', '2', ''].map((v, i) => over[i] ?? v);
const parse = (...rows: unknown[][]) => parseMasterImport([MASTER_IMPORT_HEADERS, ...rows]);

describe('parseCsv', () => {
    it('membaca titik koma, koma, tanda kutip, dan baris baru dalam sel', () => {
        expect(parseCsv('\uFEFFa;b\r\n"x;1";"kata ""y""\nlanjut"\r\n')).toEqual([['a', 'b'], ['x;1', 'kata "y"\nlanjut']]);
        expect(parseCsv('a,b\n1,')).toEqual([['a', 'b'], ['1', '']]);
    });

    it('menolak kutip yang tidak ditutup', () => {
        expect(() => parseCsv('a,b\n"1,2')).toThrow('tanda kutip');
    });

    it('template bisa dibaca kembali oleh parser', () => {
        expect(parseCsv(buildTemplateCsv())).toEqual([MASTER_IMPORT_HEADERS]);
    });
});

describe('parseMasterImport', () => {
    it('membaca satu RMA per baris dan mempertahankan digit AWB', () => {
        const { orders, rejected } = parse(row());
        expect(rejected).toEqual([]);
        expect(orders).toHaveLength(1);
        expect(orders[0]).toMatchObject({ rmaNumber: 'RMA1', trackingNumber: 'JNE0012345678901234', expectedKoli: 1 });
        expect(orders[0].items.map((i) => [i.sku, i.ownershipType])).toEqual([['SKU-1', 'FIRST_PARTY']]);
    });

    it('menolak RMA yang berisi lebih dari satu SKU (Issue #89)', () => {
        const { orders, rejected } = parse(row(), row({ 9: 'SKU-2' }));
        expect(orders).toEqual([]);
        expect(rejected.map((r) => r.row)).toEqual([2, 3]);
        expect(rejected[1].reason).toContain('satu SKU');
    });

    it('menolak seluruh RMA bila satu barisnya salah', () => {
        const { orders, rejected } = parse(row(), row({ 9: 'SKU-2', 11: '0' }));
        expect(orders).toEqual([]);
        expect(rejected.map((r) => r.row)).toEqual([2, 3]);
        expect(rejected[1].reason).toContain('Qty');
    });

    it.each([
        ['merchant kosong untuk CC', { 6: 'CC' }, 'Merchant'],
        ['AWB notasi ilmiah', { 2: '1,23E+15' }, 'notasi ilmiah'],
        ['trade type tidak dikenal', { 6: 'XX' }, 'Trade Type'],
    ])('menolak %s', (_name, over, message) => {
        expect(parse(row(over)).rejected[0].reason).toContain(message);
    });

    it('menolak angka Excel yang sudah kehilangan digit', () => {
        const cells: unknown[] = row();
        cells[2] = 12345678901234567000;
        expect(parse(cells).rejected[0].reason).toContain('terlalu panjang');
    });

    it('menolak data RMA yang berbeda antar baris, dan SKU dobel', () => {
        expect(parse(row(), row({ 9: 'SKU-2', 3: 'SiCepat' })).rejected[1].reason).toContain('Kurir berbeda');
        expect(parse(row(), row()).rejected[1].reason).toContain('dobel');
    });

    it('menerima satu AWB untuk beberapa RMA', () => {
        const { orders, rejected } = parse(row(), row({ 0: 'RMA2' }));
        expect(rejected).toEqual([]);
        expect(orders.map((o) => o.rmaNumber)).toEqual(['RMA1', 'RMA2']);
    });

    it('menolak header yang tidak sesuai', () => {
        expect(() => parseMasterImport([['No RMA'], row()])).toThrow('Format file');
    });
});

describe('classifyImport', () => {
    const [order] = parse(row()).orders;

    it('membedakan baru, tidak berubah, dan diperbarui', () => {
        expect(classifyImport([order], []).created).toHaveLength(1);
        expect(classifyImport([order], [order]).unchanged).toHaveLength(1);
        expect(classifyImport([order], [{ ...order, senderName: 'Ani' }]).updated).toHaveLength(1);
    });

    it('menerima AWB yang sudah dipakai RMA lain', () => {
        expect(classifyImport([order], [{ ...order, rmaNumber: 'RMA9' }]).created).toHaveLength(1);
    });
});
