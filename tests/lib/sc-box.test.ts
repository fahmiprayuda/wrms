import { describe, expect, it } from 'vitest';
import {
    boxesOf,
    boxGroups,
    boxOrderOf,
    boxTicketProblem,
    boxWorkProblem,
    chosenBoxes,
    joinBox,
    leaveBox,
    rowsByBox,
    scPlace,
    withBoxmates,
    type BoxMember,
    type BoxTicket,
} from '@/lib/sc-box';

const ticket = (over: Partial<BoxTicket> = {}): BoxTicket => ({
    type: 'SEND_TO_MERCHANT',
    status: 'IN_PROGRESS',
    destinationName: 'Erigo',
    logisticsPartner: null,
    outboundAwb: null,
    binCode: null,
    ...over,
});
const member = (n: number, t: BoxTicket | null = ticket()): BoxMember => ({ itemId: `i${n}`, rmaNumber: `RMA${n}`, ticket: t });

describe('boxesOf', () => {
    it('hanya box yang berisi lebih dari satu RMA', () => {
        const boxes = boxesOf([
            { rmaNumber: 'RMA2', boxId: 'a' },
            { rmaNumber: 'RMA1', boxId: 'a' },
            { rmaNumber: 'RMA3', boxId: 'b' },
            { rmaNumber: 'RMA3', boxId: 'b' },
            { rmaNumber: 'RMA4', boxId: null },
        ]);
        expect([...boxes.values()]).toEqual([{ id: 'a', rmaNumbers: ['RMA1', 'RMA2'] }]);
        expect(boxOrderOf(boxes.get('a')!, 'RMA2')).toBe('2/2');
    });

    it('memilih seluruh isi box dari satu barang', () => {
        const box = { id: 'a', rmaNumbers: ['RMA1', 'RMA2'] };
        const items = [{ n: 1, box }, { n: 2, box }, { n: 3, box: null }, { n: 4, box: null }];
        expect(withBoxmates([items[1]], items).map((i) => i.n)).toEqual([1, 2]);
        expect(withBoxmates([items[2]], items).map((i) => i.n)).toEqual([3]);
    });
});

describe('rowsByBox (Issue #125)', () => {
    const rows = ['RMA1', 'RMA2', 'RMA2', 'RMA3', 'RMA4'].map((rmaNumber, no) => ({ rmaNumber, no }));
    const result = (boxes: string[][]) => rowsByBox(rows, boxes).map((r) => [r.no, r.rmaNumber, r.boxOrder]);

    it('RMA satu box berurutan di tempat RMA pertamanya, dan barang satu RMA tetap bersama', () => {
        // Satu catatan per RMA, jadi box yang sama muncul berulang.
        expect(result([['RMA2', 'RMA4'], [], ['RMA2', 'RMA4']])).toEqual([
            [0, 'RMA1', null],
            [1, 'RMA2', '1/2'],
            [2, 'RMA2', '1/2'],
            [4, 'RMA4', '2/2'],
            [3, 'RMA3', null],
        ]);
    });

    it('urutannya tetap naik walaupun panjang No RMA berbeda', () => {
        const mixed = [{ rmaNumber: 'RMA2' }, { rmaNumber: 'RMA10' }];
        expect(rowsByBox(mixed, [['RMA10', 'RMA2']]).map((r) => r.boxOrder)).toEqual(['1/2', '2/2']);
    });

    it('urutan tidak berubah bila tidak ada yang satu box', () => {
        const plain = rows.map((r) => [r.no, r.rmaNumber, null]);
        expect(result([])).toEqual(plain);
        expect(result([[], ['RMA3']])).toEqual(plain);
    });
});

describe('boxTicketProblem', () => {
    it('menerima instruksi yang sama untuk seluruh box, dan box tanpa instruksi', () => {
        expect(boxTicketProblem([member(1), member(2)])).toBeNull();
        expect(boxTicketProblem([member(1, null), member(2, null)])).toBeNull();
        expect(boxTicketProblem([member(1, ticket({ type: 'RE_QC', destinationName: null })), member(2, ticket({ type: 'RE_QC' }))])).toBeNull();
        // Logistik yang belum diisi berarti menyusul.
        expect(boxTicketProblem([member(1, ticket({ logisticsPartner: 'JNE' })), member(2)])).toBeNull();
    });

    it('menolak instruksi untuk sebagian isi box dan menyarankan QC Ulang', () => {
        expect(boxTicketProblem([member(1), member(2, null), member(3, null)])).toMatch(
            /^RMA1 satu box dengan RMA2, RMA3 yang belum punya instruksi\..*QC Ulang untuk seluruh isi box/
        );
    });

    it('menolak jenis, tujuan, logistik, atau bin yang berbeda', () => {
        const problem = (a: Partial<BoxTicket>, b: Partial<BoxTicket>) => boxTicketProblem([member(1, ticket(a)), member(2, ticket(b))]);
        expect(problem({}, { type: 'RE_QC' })).toMatch(/jenis instruksinya berbeda: Kirim ke Merchant, QC Ulang/);
        expect(problem({}, { destinationName: 'Anker' })).toMatch(/Nama tujuan.*Anker, Erigo/);
        expect(problem({ logisticsPartner: 'JNE' }, { logisticsPartner: 'SiCepat' })).toMatch(/Logistik/);
        const move = { type: 'RELOCATION', destinationName: null } as const;
        expect(problem({ ...move, binCode: 'A-1' }, { ...move, binCode: 'A-2' })).toMatch(/bin tujuannya berbeda: A-1, A-2/);
        expect(problem({ ...move, binCode: 'A-1' }, { ...move, binCode: 'A-1' })).toBeNull();
    });

    it('barang lain dari RMA yang sama bukan box bersama', () => {
        expect(boxTicketProblem([member(1), { ...member(1, null), itemId: 'i9' }])).toBeNull();
    });

    it('SC menunggu semua tiket di box diterima', () => {
        expect(boxWorkProblem([member(1), member(2)])).toBeNull();
        expect(boxWorkProblem([member(1), member(2, ticket({ status: 'OPEN' }))])).toMatch(/Tiket RMA2 .*belum diterima/);
        expect(boxWorkProblem([member(1), member(2, null)])).toMatch(/belum punya instruksi/);
    });
});

describe('pilihan box di form serah terima', () => {
    const entry = (n: number, arrivalBoxId: string | null = null) => ({ orderId: `o${n}`, rmaNumber: `RMA${n}`, arrivalBoxId });
    const [a, b, c] = [entry(1, 'x'), entry(2, 'x'), entry(3)];

    it('awalnya mengikuti box saat datang, hanya untuk yang dicentang', () => {
        expect(boxGroups([a, b, c], {})).toEqual([['o1', 'o2']]);
        expect(boxGroups([a, c], {})).toEqual([]);
    });

    it('RMA yang dilepas tidak membawa RMA yang bergabung dengannya', () => {
        const solo = [entry(1), entry(2), entry(3)];
        const joined = joinBox(joinBox({}, solo[1], solo[0]), solo[2], solo[0]);
        expect(boxGroups(solo, joined)).toEqual([['o1', 'o2', 'o3']]);
        expect(boxGroups(solo, leaveBox(joined, 'o1'))).toEqual([['o2', 'o3']]);
        expect([...chosenBoxes(solo, leaveBox(joined, 'o1')).values()][0].rmaNumbers).toEqual(['RMA2', 'RMA3']);
    });
});

describe('scPlace', () => {
    const item = { packingStatus: 'NOT_APPLICABLE', released: false, graded: true, investigated: false, atReQc: false, binCode: 'A-1' };

    it('hanya barang yang sedang dipegang SC', () => {
        expect(scPlace(item)).toBe('A-1');
        expect(scPlace({ ...item, binCode: null })).toBe('belum di rak');
        for (const over of [{ packingStatus: 'PENDING_PACKING' }, { released: true }, { graded: false }, { investigated: true }, { atReQc: true }]) {
            expect(scPlace({ ...item, ...over })).toBeNull();
        }
    });
});
