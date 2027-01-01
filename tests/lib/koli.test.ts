import { describe, it, expect } from 'vitest';
import {
    awbKey,
    boxName,
    boxOrders,
    findBoxes,
    groupBoxes,
    koliMixReason,
    orderBox,
    resolveAwbs,
    type KoliInstruction,
    type KoliItem,
} from '@/lib/koli';

const item = (rmaNumber: string, instruction: Partial<KoliInstruction> | null = {}, over: Partial<KoliItem> = {}): KoliItem => ({
    rmaNumber,
    instruction: instruction && {
        type: 'SEND_TO_MERCHANT',
        destinationName: 'Toko A',
        logisticsPartner: null,
        outboundAwb: null,
        ...instruction,
    },
    qcDecision: null,
    partyName: null,
    ...over,
});
/** Barang dari QC yang belum punya instruksi RL. */
const fromQc = (rmaNumber: string, qcDecision: KoliItem['qcDecision'], partyName: string | null = null) =>
    item(rmaNumber, null, { qcDecision, partyName });

describe('koliMixReason: semua sudah punya instruksi RL', () => {
    it('membolehkan beberapa RMA dengan instruksi yang sama, tanpa peduli kapitalisasi', () => {
        expect(koliMixReason([item('R1'), item('R2', { destinationName: ' toko a ' })])).toBeNull();
    });

    it('menolak tujuan atau jenis yang berbeda, dan menyebut perbedaannya', () => {
        expect(koliMixReason([item('R1'), item('R2', { destinationName: 'Toko B' })])).toMatch(/tujuan.*Toko A, Toko B/);
        expect(koliMixReason([item('R1'), item('R2', { type: 'SEND_TO_CUSTOMER' })])).toMatch(/tujuan.*Kirim ke Customer, Kirim ke Merchant/);
    });

    it('menolak logistik berbeda, tetapi logistik yang masih kosong boleh', () => {
        const jne = item('R1', { logisticsPartner: 'JNE' });
        expect(koliMixReason([jne, item('R2', { logisticsPartner: 'SiCepat' })])).toMatch(/Logistik/);
        expect(koliMixReason([jne, item('R2')])).toBeNull();
    });
});

describe('koliMixReason: belum punya instruksi RL (Issue #119)', () => {
    it('tiga RMA dari QC boleh satu box bila keputusannya sama', () => {
        expect(koliMixReason(['R1', 'R2', 'R3'].map((r) => fromQc(r, 'SEND_TO_MERCHANT')))).toBeNull();
    });

    it('menolak merchant dicampur customer', () => {
        expect(koliMixReason([fromQc('R1', 'SEND_TO_MERCHANT'), fromQc('R2', 'SEND_TO_CUSTOMER')])).toMatch(/Jenis tujuan/);
    });

    it('nama merchant harus sama, kecuali datanya memang tidak ada', () => {
        const erigo = fromQc('R1', 'SEND_TO_MERCHANT', 'Erigo');
        const ventela = fromQc('R2', 'SEND_TO_MERCHANT', 'Ventela');
        expect(koliMixReason([erigo, ventela])).toMatch(/Erigo, Ventela/);
        expect(koliMixReason([ventela, erigo])).toBe(koliMixReason([erigo, ventela]));
        expect(koliMixReason([erigo, fromQc('R2', 'SEND_TO_MERCHANT', 'ERIGO ')])).toBeNull();
        expect(koliMixReason([erigo, fromQc('R2', 'SEND_TO_MERCHANT')])).toBeNull();
    });

    it('box campuran: merchant dengan merchant, customer dengan customer', () => {
        expect(koliMixReason([item('R1'), fromQc('R2', 'SEND_TO_MERCHANT', 'Nama Lain')])).toBeNull();
        expect(koliMixReason([item('R1'), fromQc('R2', 'SEND_TO_CUSTOMER')])).toMatch(/Jenis tujuan/);
        expect(koliMixReason([item('R1', { type: 'SEND_TO_SERVICE_CENTER' }), fromQc('R2', 'SEND_TO_MERCHANT')])).toMatch(/Jenis tujuan/);
    });

    it('tiket Relokasi tidak dianggap instruksi kirim, jadi keputusan QC yang dipakai', () => {
        const relocated = item('R1', { type: 'RELOCATION', destinationName: null }, { qcDecision: 'SEND_TO_MERCHANT' });
        expect(koliMixReason([relocated, fromQc('R2', 'SEND_TO_MERCHANT')])).toBeNull();
        expect(koliMixReason([relocated, fromQc('R2', 'SEND_TO_CUSTOMER')])).toMatch(/Jenis tujuan/);
    });

    it('barang SC yang tiketnya dibatalkan tidak boleh digabung dengan RMA lain', () => {
        expect(koliMixReason([item('R1', null), item('R1', null)])).toBeNull();
        expect(koliMixReason([item('R1', null), item('R2')])).toMatch(/^R1 belum punya tujuan/);
        expect(koliMixReason([item('R1', null), fromQc('R2', 'SEND_TO_MERCHANT')])).toMatch(/^R1 belum punya tujuan/);
    });
});

const row = (rmaNumber: string, packageCode = 'PKG-A', contents = [rmaNumber], sku = 'S1') => ({
    sku,
    packageCode,
    returnOrder: { rmaNumber },
    koli: { weightKg: 2, items: contents.map((r) => ({ returnOrder: { rmaNumber: r } })) },
});

describe('urutan RMA dalam box (Issue #119)', () => {
    it('mengikuti No RMA dan tidak bergantung pada urutan datanya', () => {
        expect(Object.fromEntries(boxOrders(['R3', 'R1', 'R2', 'R1']))).toEqual({ R1: '1/3', R2: '2/3', R3: '3/3' });
        expect(boxOrders(['R9']).get('R9')).toBe('1/1');
    });

    it('barang satu RMA memakai urutan yang sama', () => {
        const items = orderBox([row('R2'), row('R1', 'PKG-A', [], 'S2'), row('R1', 'PKG-A', [], 'S3')]);
        expect(items.map((i) => [i.returnOrder.rmaNumber, i.sku, i.boxOrder])).toEqual([
            ['R1', 'S2', '1/2'],
            ['R1', 'S3', '1/2'],
            ['R2', 'S1', '2/2'],
        ]);
    });

    it('groupBoxes menghitung dari seluruh isi box walaupun sebagian isinya tidak ada di daftar', () => {
        const all = ['R1', 'R2', 'R3'];
        const boxes = groupBoxes([row('R3', 'PKG-A', all), row('R8', 'PKG-B'), row('R2', 'PKG-A', all)]);
        expect(boxes.map((b) => [b.code, b.weightKg, b.rmaNumbers, b.items.map((i) => i.boxOrder)])).toEqual([
            ['PKG-A', 2, all, ['2/3', '3/3']],
            ['PKG-B', 2, ['R8'], ['1/1']],
        ]);
    });

    it('box di pesan disebut dari No RMA isinya', () => {
        expect(boxName(['R2', 'R1'])).toBe('Box R1, R2');
        expect(boxName(['R5', 'R4', 'R3', 'R2', 'R1'])).toBe('Box R1, R2, R3 dan 2 RMA lain');
    });
});

describe('findBoxes', () => {
    const box = (code: string, ...items: [string, string | null][]) => ({
        code,
        items: items.map(([rmaNumber, outboundAwb]) => ({ rmaNumber, outboundAwb })),
    });
    const boxes = [box('A', ['RMA1', 'RMA1-291226'], ['RMA2', null]), box('B', ['RMA3', null]), box('C', ['RMA3', null])];
    const codes = (scan: string) => findBoxes(boxes, scan).map((b) => b.code);

    it('No RMA atau AWB keluar salah satu isinya menemukan box-nya', () => {
        expect(codes('rma2 ')).toEqual(['A']);
        expect(codes('RMA1-291226')).toEqual(['A']);
        expect(codes('RMA9')).toEqual([]);
        expect(codes('RMA1-29')).toEqual([]);
    });

    it('mengembalikan semua box bila satu RMA dikemas terpisah', () => {
        expect(codes('RMA3')).toEqual(['B', 'C']);
    });
});

describe('resolveAwbs', () => {
    const packed = (rmaNumber: string, instruction: Partial<KoliInstruction> = {}, koliCode = 'K1') => ({ ...item(rmaNumber, instruction), koliCode });
    const key = (rmaNumber: string, koliCode = 'K1') => awbKey({ koliCode, rmaNumber });

    it('memakai AWB dari RL, atau isian Outbound bila RL belum mengisi', () => {
        const awbs = resolveAwbs([packed('R1', { outboundAwb: 'AWB1' }), packed('R2')], { [key('R2')]: ' AWB2 ' });
        expect(Object.fromEntries(awbs)).toEqual({ [key('R1')]: 'AWB1', [key('R2')]: 'AWB2' });
    });

    it('menolak isian yang berbeda dari AWB RL', () => {
        expect(() => resolveAwbs([packed('R1', { outboundAwb: 'AWB1' })], { [key('R1')]: 'LAIN' })).toThrow(/tidak sama/);
    });

    it('mewajibkan AWB kecuali Tukar Guling dan IR', () => {
        expect(() => resolveAwbs([packed('R1')], {})).toThrow(/wajib/);
        const optional = [packed('R1', { type: 'EXCHANGE_SUPPLIER' }), packed('R2', { type: 'SEND_TO_WAREHOUSE_IR' })];
        expect([...resolveAwbs(optional, {}).values()]).toEqual([null, null]);
    });

    it('menolak satu AWB untuk dua RMA', () => {
        expect(() => resolveAwbs([packed('R1'), packed('R2')], { [key('R1')]: 'X', [key('R2')]: 'x' })).toThrow(/satu RMA/);
    });

    it('dua paket dari RMA yang sama boleh dikirim dengan AWB berbeda, atau satu AWB (Issue #139)', () => {
        const two = [packed('R1'), packed('R1', {}, 'K2')];
        const resolved = (a: string, b: string) => [...resolveAwbs(two, { [key('R1')]: a, [key('R1', 'K2')]: b }).values()];
        expect(resolved('X', 'Y')).toEqual(['X', 'Y']);
        expect(resolved('X', 'X')).toEqual(['X', 'X']);
        expect(() => resolveAwbs(two, { [key('R1')]: 'X' })).toThrow(/wajib/);
    });
});
