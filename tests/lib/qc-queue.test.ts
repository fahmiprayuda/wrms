import { describe, expect, it } from 'vitest';
import { pendingQcEntries, type QcQueueOrder } from '@/lib/qc-queue';

interface TestShipment {
    id: string;
    shipmentType: string;
    shipmentSeq: number;
    qcHandoverAt: Date | null;
    qcReceivedAt: Date | null;
    rlInstruction?: { returnItemId: string; qcDoneAt?: Date | null } | null;
}
interface TestItem {
    id: string;
    currentGrade: string | null;
    inspectionRecords: { shipmentId: string | null }[];
    investigations: { status: 'OPEN' | 'PENDING_BAC'; rootCause: 'QC_INPUT_ERROR' | 'NOT_FOUND' | null; updatedAt: Date }[];
    instructions?: { ticketNumber: string; status: 'OPEN' | 'IN_PROGRESS' | 'DONE' | 'REJECTED'; sentToQcAt: Date | null }[];
}

const received = new Date('2026-12-26T03:00:00Z');
const reopened = new Date('2026-12-27T03:00:00Z');

const shipment = (id: string, extra: Partial<TestShipment> = {}): TestShipment => ({
    id, shipmentType: 'MAIN', shipmentSeq: 1, qcHandoverAt: received, qcReceivedAt: received, ...extra,
});
const item = (extra: Partial<TestItem> = {}): TestItem => ({
    id: 'i1', currentGrade: null, inspectionRecords: [], investigations: [], ...extra,
});
const order = (extra: Partial<QcQueueOrder<TestShipment, TestItem>> = {}): QcQueueOrder<TestShipment, TestItem> => ({
    needsReQc: false, qcReceivedAt: null, shipments: [shipment('s1')], returnItems: [item()], lockedShipmentIds: [], ...extra,
});
const ids = (o: QcQueueOrder<TestShipment, TestItem>) =>
    pendingQcEntries(o).map((e) => [e.shipment?.id ?? null, e.item?.id ?? null, e.revision]);

describe('Pending QC Queue (Issue #117)', () => {
    it('memuat paket yang sudah di-scan QC dan belum dinilai, sejak waktu scan-nya', () => {
        expect(pendingQcEntries(order())).toEqual([
            expect.objectContaining({ revision: false, waitingSince: received }),
        ]);
        expect(ids(order({ shipments: [shipment('s1', { qcReceivedAt: null })] }))).toEqual([]);
        expect(ids(order({ shipments: [shipment('s1', { qcHandoverAt: null })] }))).toEqual([]);
    });

    it('paket yang sudah dinilai keluar, paket susulannya tetap antre', () => {
        const graded = item({ currentGrade: 'A', inspectionRecords: [{ shipmentId: 's1' }] });
        const shipments = [shipment('s1'), shipment('s2', { shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2 })];
        expect(ids(order({ returnItems: [graded] }))).toEqual([]);
        expect(ids(order({ returnItems: [graded], shipments }))).toEqual([['s2', 'i1', false]]);
    });

    it('RMA tanpa data barang tetap antre supaya datanya bisa dilengkapi', () => {
        expect(ids(order({ returnItems: [] }))).toEqual([['s1', null, false]]);
    });

    it('putaran QC ulang memakai barang di tiketnya', () => {
        const items = [
            item({ inspectionRecords: [{ shipmentId: 's1' }] }),
            item({ id: 'i2', inspectionRecords: [{ shipmentId: 's1' }] }),
        ];
        const round = shipment('r1', { shipmentType: 'RE_QC', rlInstruction: { returnItemId: 'i2' } });
        expect(ids(order({ returnItems: items, shipments: [shipment('s1'), round] }))).toEqual([['r1', 'i2', false]]);
    });

    it('needsReQc membuka lagi kedatangan yang hasilnya tidak terkunci', () => {
        const graded = item({ currentGrade: 'A', inspectionRecords: [{ shipmentId: 's1' }] });
        expect(ids(order({ needsReQc: true, returnItems: [graded] }))).toEqual([['s1', 'i1', false]]);
        expect(ids(order({ needsReQc: true, returnItems: [graded], lockedShipmentIds: ['s1'] }))).toEqual([]);
    });

    it('data lama tanpa ReturnShipment', () => {
        const legacy = { shipments: [], qcReceivedAt: received };
        expect(ids(order(legacy))).toEqual([[null, 'i1', false]]);
        expect(ids(order({ ...legacy, returnItems: [item({ currentGrade: 'B' })] }))).toEqual([]);
        expect(ids(order({ ...legacy, needsReQc: true, returnItems: [item({ currentGrade: 'B' })] }))).toEqual([[null, 'i1', false]]);
        expect(ids(order({ shipments: [], qcReceivedAt: null }))).toEqual([]);
    });
});

describe('RMA lama yang datang lagi (Issue #137)', () => {
    it('hasil QC tanpa kedatangan adalah milik kedatangan pertama, jadi susulannya tetap antre', () => {
        const graded = item({ currentGrade: 'B', inspectionRecords: [{ shipmentId: null }] });
        const shipments = [shipment('s1'), shipment('s2', { shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2 })];
        expect(ids(order({ returnItems: [graded], shipments }))).toEqual([['s2', 'i1', false]]);
    });
});

describe('paket susulan dan QC ulang barang pertamanya (Issue #135)', () => {
    const extra = shipment('s2', { shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2 });
    const round = (qcDoneAt: Date | null) =>
        shipment('r1', { shipmentType: 'RE_QC', shipmentSeq: 2, rlInstruction: { returnItemId: 'i1', qcDoneAt } });
    const waits = (o: QcQueueOrder<TestShipment, TestItem>) => pendingQcEntries(o).map((e) => [e.shipment?.id, e.waitingFor]);
    const ticket = { ticketNumber: 'TKT-1', status: 'IN_PROGRESS', sentToQcAt: null } as const;
    const first = (extra: Partial<TestItem> = {}) => item({ currentGrade: 'A', inspectionRecords: [{ shipmentId: 's1' }], ...extra });

    it('susulannya menunggu selama tiket berjalan, sedangkan form QC ulangnya bisa diisi', () => {
        const shipments = [shipment('s1'), extra];
        expect(waits(order({ returnItems: [first({ instructions: [ticket] })], shipments }))).toEqual([
            ['s2', 'Menunggu barang pertama dari SC (TKT-1).'],
        ]);
        const atQc = first({ instructions: [{ ...ticket, sentToQcAt: reopened }] });
        expect(waits(order({ returnItems: [atQc], shipments: [...shipments, round(null)] }))).toEqual([
            ['s2', expect.stringContaining('TKT-1')],
            ['r1', null],
        ]);
    });

    it('tiket yang ditolak SC membuka susulannya lagi', () => {
        const rejected = first({ instructions: [{ ...ticket, status: 'REJECTED' }] });
        expect(waits(order({ returnItems: [rejected], shipments: [shipment('s1'), extra] }))).toEqual([['s2', null]]);
    });

    it('susulannya keluar dari antrean setelah hasil QC ulang disimpan; yang baru di-scan sesudahnya tetap antre', () => {
        const done = first({ inspectionRecords: [{ shipmentId: 'r1' }, { shipmentId: 's1' }], instructions: [{ ...ticket, status: 'DONE' }] });
        const late = shipment('s3', { shipmentType: 'SUPPLEMENTARY', shipmentSeq: 3, qcReceivedAt: new Date('2026-12-28T03:00:00Z') });
        const shipments = [shipment('s1'), extra, round(reopened)];
        expect(waits(order({ returnItems: [done], shipments }))).toEqual([]);
        expect(waits(order({ returnItems: [done], shipments: [...shipments, late] }))).toEqual([['s3', null]]);
    });
});

describe('revisi hasil QC di Pending QC Queue', () => {
    const request = { status: 'OPEN', rootCause: 'QC_INPUT_ERROR', updatedAt: reopened } as const;
    const graded = (extra: Partial<TestItem> = {}) =>
        item({ currentGrade: 'A', inspectionRecords: [{ shipmentId: 's1' }], investigations: [request], ...extra });

    it('ikut antre sejak kasusnya dibuka untuk revisi, pada form hasil terakhirnya', () => {
        const records = [{ shipmentId: 's2' }, { shipmentId: 's1' }];
        const shipments = [shipment('s1'), shipment('s2', { shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2 })];
        expect(pendingQcEntries(order({ returnItems: [graded({ inspectionRecords: records })], shipments }))).toEqual([
            expect.objectContaining({ shipment: shipments[1], revision: true, waitingSince: reopened }),
        ]);
    });

    it('kasus yang masih dicari atau menunggu BAC tidak ikut', () => {
        for (const investigation of [
            { ...request, rootCause: null },
            { ...request, status: 'PENDING_BAC', rootCause: 'NOT_FOUND' } as const,
        ]) {
            expect(ids(order({ returnItems: [graded({ investigations: [investigation] })] }))).toEqual([]);
        }
    });

    it('satu form hanya tampil sekali', () => {
        expect(ids(order({ needsReQc: true, returnItems: [graded()] }))).toEqual([['s1', 'i1', true]]);
        const legacy = graded({ inspectionRecords: [{ shipmentId: null }] });
        expect(ids(order({ shipments: [], qcReceivedAt: received, needsReQc: true, returnItems: [legacy] }))).toEqual([[null, 'i1', true]]);
    });
});
