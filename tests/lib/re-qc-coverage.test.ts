import { describe, expect, it } from 'vitest';
import { arrivalsOfRound, isMerged, mergedRound, mergeWait, type CoverageShipment, type MergeTicket } from '@/lib/re-qc-coverage';
import { getQcEditLock } from '@/services/qc-result-service';

const at = (hour: number) => new Date(Date.UTC(2027, 0, 5, hour));
const ticket = (id: string, extra: Partial<MergeTicket> = {}): MergeTicket => ({
    id, ticketNumber: `TKT-${id}`, status: 'OPEN', sentToQcAt: null, qcDoneAt: null, returnItemId: 'i1', ...extra,
});
const atQc = (id: string) => ticket(id, { status: 'IN_PROGRESS', sentToQcAt: at(4) });
const done = (id: string) => ticket(id, { status: 'DONE', sentToQcAt: at(4), qcDoneAt: at(6) });
const arrival = (id: string, mergeTicket: MergeTicket | null = null, extra: Partial<CoverageShipment> = {}): CoverageShipment => ({
    id, shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2, reQcSeq: 0, qcReceivedAt: at(3), mergeTicket, _count: { inspectionRecords: 0 }, ...extra,
});
const round = (id: string, rlInstructionId: string, extra: Partial<CoverageShipment> = {}): CoverageShipment => ({
    id, shipmentType: 'RE_QC', shipmentSeq: 2, reQcSeq: 1, qcReceivedAt: at(5), rlInstructionId, ...extra,
});

describe('tiket QC Ulang hanya menyatukan form yang memintanya (Issue #139)', () => {
    it('putaran QC ulang memuat form yang ditautkan ke tiketnya, bukan semua susulan RMA itu', () => {
        const all = [arrival('s2', atQc('t1')), arrival('s3'), arrival('s4', atQc('t2')), round('r1', 't1')];
        expect(arrivalsOfRound(all[3], all).map((s) => s.id)).toEqual(['s2']);
        expect(arrivalsOfRound(round('r9', 't9'), all)).toEqual([]);
        // Form kedatangan biasa tidak menyatukan apa pun.
        expect(arrivalsOfRound(all[1], all)).toEqual([]);
    });

    it('dianggap dinilai setelah hasil QC ulangnya disimpan', () => {
        const all = [arrival('s2', done('t1')), arrival('s3', atQc('t2')), round('r1', 't1'), round('r2', 't2', { reQcSeq: 2 })];
        expect(isMerged(all[0])).toBe(true);
        expect(mergedRound(all[0], all)?.id).toBe('r1');
        expect(isMerged(all[1])).toBe(false);
        expect(mergedRound(all[1], all)).toBeNull();
        expect(isMerged(arrival('s4'))).toBe(false);
    });

    it('menunggu selama tiketnya aktif, dan terbuka lagi setelah ditolak atau dibatalkan', () => {
        expect(mergeWait(arrival('s2', ticket('t1')))).toBe('Menunggu barang sebelumnya dari SC (TKT-t1).');
        expect(mergeWait(arrival('s2', atQc('t1')))).toBe('Diperiksa bersama barang sebelumnya di form QC Ulang (TKT-t1).');
        for (const status of ['REJECTED', 'CANCELLED'] as const) expect(mergeWait(arrival('s2', ticket('t1', { status })))).toBeNull();
        expect(mergeWait(arrival('s2', done('t1')))).toBeNull();
        expect(mergeWait(arrival('s2'))).toBeNull();
    });
});

describe('kunci form selama QC ulang', () => {
    type LockArgs = Parameters<typeof getQcEditLock>;
    const sc = (receivedAt: Date | null = null) => ({
        warehouseHandoverAt: receivedAt, warehouseReceivedAt: receivedAt, scValidationStatus: receivedAt ? 'MATCHED' : 'PENDING',
    });
    const main = { ...arrival('s1', null, { shipmentType: 'MAIN', shipmentSeq: 1, _count: { inspectionRecords: 1 } }), ...sc(at(1)) };
    const item = (extra: object = {}) =>
        ({
            id: 'i1', arrivalId: null, previousItemId: null, mergedIntoId: null, currentGrade: 'GRADE_A', packingStatus: 'NOT_APPLICABLE',
            packerHandoverManifestId: null, outboundReleasedAt: null, investigations: [], ...extra,
        }) as unknown as LockArgs[0];
    const lock = (target: string, of: LockArgs[0], others: CoverageShipment[]) => {
        const shipments = [main, ...others.map((s) => ({ ...sc(), ...s }))].map((s) => ({
            ...s,
            investigations: s.investigations ?? [],
            _count: s._count ?? { inspectionRecords: 0 },
            rlInstruction: s.rlInstructionId ? { returnItemId: 'i1' } : null,
        }));
        return getQcEditLock(of, { ...sc(at(1)), shipments } as unknown as LockArgs[1], target);
    };

    it('susulan yang belum dinilai bisa diisi walaupun barang pertamanya sedang QC ulang karena tiket RL', () => {
        expect(lock('s2', undefined, [arrival('s2')])).toBeNull();
        expect(lock('s2', undefined, [arrival('s2'), round('r1', 't1')])).toBeNull();
    });

    it('susulan yang meminta QC ulang menunggu tiketnya, sedangkan form QC ulangnya bisa diisi', () => {
        expect(lock('s2', undefined, [arrival('s2', ticket('t1'))])).toMatch(/Menunggu barang sebelumnya dari SC/);
        const atRound = [arrival('s2', atQc('t1')), round('r1', 't1')];
        expect(lock('s2', undefined, atRound)).toMatch(/form QC Ulang/);
        expect(lock('r1', item(), atRound)).toBeNull();
    });

    it('terkunci setelah dinilai bersama, dan hasil lama barang pertama juga tidak bisa diubah', () => {
        const after = [arrival('s2', done('t1')), round('r1', 't1', { _count: { inspectionRecords: 1 } })];
        expect(lock('s2', undefined, after)).toBe('Paket ini sudah dinilai bersama Form QC 1 (QC Ulang).');
        expect(lock('s1', item(), after)).not.toBeNull();
        expect(lock('r1', item(), after)).toBeNull();
    });

    it('barang yang sudah disatukan tidak bisa dinilai lagi', () => {
        const merged = item({ id: 'i2', arrivalId: 's2', mergedIntoId: 'i1' });
        expect(lock('s2', merged, [arrival('s2')])).toMatch(/sudah disatukan/);
    });
});
