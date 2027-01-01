import { describe, it, expect } from 'vitest';
import { koliLabel } from '@/constants/koli';
import { assignBoxes, awbsOfItem, findKoliProblem, groupByAwb, missingBoxmates, rmasOfAwb } from '@/lib/shared-awb';

const pkg = (rmaNumber: string, trackingNumber: string, koliCount = 1) => ({ id: rmaNumber, rmaNumber, trackingNumber, koliCount });

describe('rmasOfAwb', () => {
    const items = [pkg('RMA1', 'JNE1'), pkg('RMA2', 'jne1'), pkg('RMA2', 'JNE1'), pkg('RMA3', 'JNE3')];

    it('mengembalikan setiap RMA di AWB sekali saja', () => {
        expect(rmasOfAwb(items, ' jne1 ')).toEqual(['RMA1', 'RMA2']);
        expect(rmasOfAwb(items, 'JNE3')).toEqual(['RMA3']);
    });

    it('kosong untuk kode RMA', () => {
        expect(rmasOfAwb(items, 'RMA1')).toEqual([]);
    });
});

describe('findKoliProblem', () => {
    it('menerima beberapa RMA dalam satu box, urutan apa pun', () => {
        expect(findKoliProblem([pkg('RMA2', 'jne1', 0), pkg('RMA1', 'JNE1', 1), pkg('RMA3', 'JNE1', 0)])).toBeNull();
    });

    it('menolak koli 0 bila tidak ada box untuk AWB itu', () => {
        expect(findKoliProblem([pkg('RMA1', 'JNE1', 0), pkg('RMA2', 'JNE1', 0)])).toContain('JNE1');
        expect(findKoliProblem([pkg('RMA1', 'JNE1', 1), pkg('RMA2', 'JNE2', 0)])).toContain('JNE2');
    });

    it('tetap membatasi 99 koli', () => {
        expect(findKoliProblem([pkg('RMA1', 'JNE1', 100)])).toBe('Koli harus 1–99.');
    });
});

describe('assignBoxes', () => {
    const labels = (...items: ReturnType<typeof pkg>[]) => assignBoxes(items).map(koliLabel);

    it('menomori RMA dalam satu box dan membiarkan box berisi satu RMA', () => {
        expect(labels(pkg('RMA1', 'JNE1', 1), pkg('RMA9', 'JNE9', 2), pkg('RMA2', 'jne1', 0), pkg('RMA3', 'JNE1', 0))).toEqual([
            '1/3', '2 Koli', '2/3', '3/3',
        ]);
    });

    it('memisahkan beberapa box dalam satu AWB', () => {
        const items = [pkg('RMA1', 'JNE1', 1), pkg('RMA2', 'JNE1', 1), pkg('RMA3', 'JNE1', 0)];
        expect(labels(...items)).toEqual(['1 Koli', '1/2', '2/2']);
    });

    it('tetap menampilkan jumlah koli bila box pemilik lebih dari satu', () => {
        expect(labels(pkg('RMA2', 'JNE1', 0), pkg('RMA1', 'JNE1', 2))).toEqual(['1/2', '2/2 (2 Koli)']);
    });

    it('tidak mengarang box bila pemiliknya tidak ada', () => {
        expect(assignBoxes([pkg('RMA1', 'JNE1', 0), pkg('RMA2', 'JNE1', 0)]).map((p) => p.boxId)).toEqual([null, null]);
    });
});

describe('groupByAwb', () => {
    const rmas = (items: { rmaNumber: string }[]) => items.map((i) => i.rmaNumber);

    it('menyejajarkan AWB yang sama tanpa mengubah urutan scan di dalamnya', () => {
        const items = [pkg('RMA1', 'JNE1'), pkg('RMA9', 'JNE9'), pkg('RMA2', 'jne1', 0), pkg('RMA8', 'JNE9', 0), pkg('RMA3', 'JNE1', 0)];
        expect(rmas(groupByAwb(items))).toEqual(['RMA1', 'RMA2', 'RMA3', 'RMA9', 'RMA8']);
    });

    it('mengurutkan RMA dalam box walaupun datanya datang terbalik, dan tidak mencampur box', () => {
        const boxed = assignBoxes([pkg('RMA1', 'JNE1'), pkg('RMA2', 'JNE1', 0), pkg('RMA3', 'JNE1'), pkg('RMA4', 'JNE1', 0)]);
        const [a, b, c, d] = boxed;
        expect(rmas(groupByAwb([d, b, c, a]))).toEqual(['RMA3', 'RMA4', 'RMA1', 'RMA2']);
    });
});

describe('missingBoxmates', () => {
    it('menunjukkan RMA satu box yang tertinggal, bukan box lain', () => {
        const [a, b, c] = assignBoxes([pkg('RMA1', 'JNE1', 1), pkg('RMA2', 'JNE1', 0), pkg('RMA3', 'JNE1', 1)]);
        expect(missingBoxmates([a], [a, b, c])).toEqual([b]);
        expect(missingBoxmates([a, b], [a, b, c])).toEqual([]);
    });
});

describe('awbsOfItem (Issue #139)', () => {
    type Shipment = Parameters<typeof awbsOfItem>[0]['returnOrder']['shipments'][number];
    const shipment = (id: string, shipmentType: string, over: Partial<Shipment> = {}): Shipment => ({
        id, trackingNumber: `AWB-${id}`, shipmentType, broughtItems: [], mergeTicket: null, _count: { inspectionRecords: 0 }, ...over,
    });
    const awbs = (id: string, arrivalId: string | null, ...shipments: Shipment[]) =>
        awbsOfItem({ id, arrivalId, returnOrder: { trackingNumber: 'AWB-s1', shipments } });
    const main = shipment('s1', 'MAIN');
    const own = shipment('s2', 'SUPPLEMENTARY', { broughtItems: [{ id: 'i2', mergedIntoId: null }], _count: { inspectionRecords: 1 } });

    it('tiap barang memakai AWB paketnya sendiri', () => {
        expect(awbs('i1', null, main, own)).toEqual(['AWB-s1']);
        expect(awbs('i2', 's2', main, own)).toEqual(['AWB-s2']);
    });

    it('paket susulan yang belum dinilai bukan AWB barang pertama', () => {
        expect(awbs('i1', null, main, shipment('s2', 'SUPPLEMENTARY'))).toEqual(['AWB-s1']);
    });

    it('barang hasil QC ulang dikenali dari semua paket yang disatukan', () => {
        const done = { returnItemId: 'i1', qcDoneAt: new Date() };
        const merged = { ...own, broughtItems: [{ id: 'i2', mergedIntoId: 'i1' }] };
        const ungraded = shipment('s3', 'SUPPLEMENTARY', { mergeTicket: done });
        expect(awbs('i1', null, main, merged, ungraded)).toEqual(['AWB-s1', 'AWB-s2', 'AWB-s3']);
        expect(awbs('i9', 's9', main, merged, ungraded)).toEqual([]);
        expect(awbs('i1', null, main, shipment('s3', 'SUPPLEMENTARY', { mergeTicket: { ...done, qcDoneAt: null } }))).toEqual(['AWB-s1']);
    });

    it('data lama: susulan yang hasilnya tercatat di barang pertama; putaran QC ulang bukan paket', () => {
        const old = shipment('s2', 'SUPPLEMENTARY', { _count: { inspectionRecords: 1 } });
        expect(awbs('i1', null, main, old, shipment('r1', 'RE_QC', { _count: { inspectionRecords: 1 } }))).toEqual(['AWB-s1', 'AWB-s2']);
    });
});
