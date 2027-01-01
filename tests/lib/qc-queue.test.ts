import { describe, expect, it } from 'vitest';
import { pendingQcEntries, type QcQueueOrder } from '@/lib/qc-queue';
import type { MergeTicket } from '@/lib/re-qc-coverage';

interface TestShipment {
    id: string;
    shipmentType: string;
    shipmentSeq: number;
    qcHandoverAt: Date | null;
    qcReceivedAt: Date | null;
    rlInstructionId?: string | null;
    rlInstruction?: { returnItemId: string } | null;
    mergeTicket?: MergeTicket | null;
}
interface TestItem {
    id: string;
    arrivalId: string | null;
    previousItemId?: string | null;
    currentGrade: string | null;
    inspectionRecords: { shipmentId: string | null }[];
    investigations: { status: 'OPEN' | 'PENDING_BAC'; rootCause: 'QC_INPUT_ERROR' | 'NOT_FOUND' | null; updatedAt: Date }[];
}

const received = new Date('2026-12-26T03:00:00Z');
const reopened = new Date('2026-12-27T03:00:00Z');

const shipment = (id: string, extra: Partial<TestShipment> = {}): TestShipment => ({
    id, shipmentType: 'MAIN', shipmentSeq: 1, qcHandoverAt: received, qcReceivedAt: received, ...extra,
});
const item = (extra: Partial<TestItem> = {}): TestItem => ({
    id: 'i1', arrivalId: null, currentGrade: null, inspectionRecords: [], investigations: [], ...extra,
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

describe('tiap kedatangan punya barang sendiri (Issue #139)', () => {
    const extra = (mergeTicket: MergeTicket | null = null) => shipment('s2', { shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2, mergeTicket });
    const round = shipment('r1', { shipmentType: 'RE_QC', shipmentSeq: 2, rlInstructionId: 't1', rlInstruction: { returnItemId: 'i1' } });
    const waits = (o: QcQueueOrder<TestShipment, TestItem>) => pendingQcEntries(o).map((e) => [e.shipment?.id, e.waitingFor]);
    const ticket: MergeTicket = { id: 't1', ticketNumber: 'TKT-1', status: 'IN_PROGRESS', sentToQcAt: null, qcDoneAt: null, returnItemId: 'i1' };
    const first = (records = ['s1']) => item({ currentGrade: 'A', inspectionRecords: records.map((shipmentId) => ({ shipmentId })) });

    it('QC ulang barang pertama dari RL tidak menahan atau menutup form susulannya', () => {
        const shipments = [shipment('s1'), extra(), round];
        expect(waits(order({ returnItems: [first()], shipments }))).toEqual([['s2', null], ['r1', null]]);
        expect(waits(order({ returnItems: [first(['r1', 's1'])], shipments }))).toEqual([['s2', null]]);
    });

    it('susulan yang meminta QC ulang menunggu tiketnya, lalu keluar setelah dinilai bersama', () => {
        const requested = (t: Partial<MergeTicket>, records?: string[], rounds = [round]) =>
            waits(order({ returnItems: [first(records)], shipments: [shipment('s1'), extra({ ...ticket, ...t }), ...rounds] }));
        expect(requested({}, undefined, [])).toEqual([['s2', 'Menunggu barang sebelumnya dari SC (TKT-1).']]);
        expect(requested({ sentToQcAt: reopened })).toEqual([['s2', expect.stringContaining('TKT-1')], ['r1', null]]);
        expect(requested({ status: 'REJECTED' }, undefined, [])).toEqual([['s2', null]]);
        expect(requested({ status: 'DONE', sentToQcAt: received, qcDoneAt: reopened }, ['r1', 's1'])).toEqual([]);
    });

    it('susulan ketiga tetap antre walaupun susulan kedua sudah punya barang sendiri', () => {
        const second = item({ id: 'i2', arrivalId: 's2', currentGrade: 'A', inspectionRecords: [{ shipmentId: 's2' }] });
        const third = shipment('s3', { shipmentType: 'SUPPLEMENTARY', shipmentSeq: 3 });
        expect(ids(order({ returnItems: [first(), second], shipments: [shipment('s1'), extra(), third] }))).toEqual([['s3', 'i1', false]]);
    });

    it('barang yang datang lagi dinilai di formnya sendiri, tanpa membuka form kedatangan lain', () => {
        const back = item({ id: 'i2', arrivalId: 's2', previousItemId: 'i1' });
        const shipments = [shipment('s1'), shipment('s2', { shipmentType: 'RETURN_FROM_MP', shipmentSeq: 2 })];
        expect(ids(order({ needsReQc: true, returnItems: [back, first()], shipments }))).toEqual([['s2', 'i2', false]]);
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
