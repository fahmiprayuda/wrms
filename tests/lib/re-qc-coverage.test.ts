import { describe, expect, it } from 'vitest';
import { arrivalsOfRound, coveringRound, reQcWait, type CoverageShipment } from '@/lib/re-qc-coverage';
import { getQcEditLock } from '@/services/qc-result-service';

const at = (hour: number) => new Date(Date.UTC(2027, 0, 5, hour));
const arrival = (id: string, extra: Partial<CoverageShipment> = {}): CoverageShipment => ({
    id, shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2, reQcSeq: 0, qcReceivedAt: at(3), _count: { inspectionRecords: 0 }, ...extra,
});
const round = (id: string, qcDoneAt: Date | null, extra: Partial<CoverageShipment> = {}): CoverageShipment => ({
    id, shipmentType: 'RE_QC', shipmentSeq: 2, reQcSeq: 1, qcReceivedAt: at(5), rlInstruction: { returnItemId: 'i1', qcDoneAt }, ...extra,
});
const main = arrival('s1', { shipmentType: 'MAIN', shipmentSeq: 1, _count: { inspectionRecords: 1 } });
const items: { id: string; previousItemId: string | null }[] = [{ id: 'i1', previousItemId: null }];
const covering = (s: CoverageShipment, rounds: CoverageShipment[], returnItems = items, itemId = 'i1') =>
    coveringRound(s, { shipments: [main, s, ...rounds], returnItems }, itemId)?.id ?? null;

describe('coveringRound (Issue #135)', () => {
    it('susulan yang sudah di-scan saat hasil QC ulang disimpan ikut dinilai', () => {
        expect(covering(arrival('s2'), [round('r1', at(6))])).toBe('r1');
        expect(covering(arrival('s2'), [round('r1', null)])).toBeNull();
    });

    it('yang belum atau baru di-scan sesudahnya tetap punya form sendiri', () => {
        expect(covering(arrival('s2', { qcReceivedAt: null }), [round('r1', at(6))])).toBeNull();
        expect(covering(arrival('s2', { qcReceivedAt: at(7) }), [round('r1', at(6))])).toBeNull();
    });

    it('memakai putaran pertama yang memeriksanya, bukan yang terakhir', () => {
        expect(covering(arrival('s2'), [round('r2', at(9), { reQcSeq: 2 }), round('r1', at(6))])).toBe('r1');
    });

    it('hanya untuk paket susulan', () => {
        expect(covering(main, [round('r1', at(6))])).toBeNull();
        expect(covering(arrival('s2', { shipmentType: 'RETURN_FROM_MP' }), [round('r1', at(6))])).toBeNull();
    });

    it('tetap berlaku setelah barangnya keluar lalu datang lagi, tetapi tidak untuk barang lain', () => {
        const back = [...items, { id: 'i2', previousItemId: 'i1' }];
        expect(covering(arrival('s2'), [round('r1', at(6))], back, 'i2')).toBe('r1');
        expect(covering(arrival('s2'), [round('r1', at(6))], [...items, { id: 'x', previousItemId: null }], 'x')).toBeNull();
    });

    it('paket yang sedang dicari saat itu tidak ikut dinilai, walaupun ketemu belakangan', () => {
        const searched = (resolvedAt: Date | null) => arrival('s2', { investigations: [{ status: 'RESOLVED', openedAt: at(4), resolvedAt }] });
        expect(covering(searched(at(8)), [round('r1', at(6))])).toBeNull();
        expect(covering(searched(null), [round('r1', at(6))])).toBeNull();
        expect(covering(searched(at(5)), [round('r1', at(6))])).toBe('r1');
    });
});

describe('arrivalsOfRound', () => {
    const ids = (r: CoverageShipment, others: CoverageShipment[]) =>
        arrivalsOfRound(r, { shipments: [main, ...others, r], returnItems: items }).map((s) => s.id);

    it('sebelum disimpan: susulan yang sudah di-scan, belum dinilai, dan tidak sedang dicari', () => {
        const others = [
            arrival('siap'),
            arrival('belum-scan', { qcReceivedAt: null }),
            arrival('sudah-dinilai', { _count: { inspectionRecords: 1 } }),
            arrival('dicari', { investigations: [{ status: 'OPEN', openedAt: at(4), resolvedAt: null }] }),
        ];
        expect(ids(round('r1', null), others)).toEqual(['siap']);
    });

    it('setelah disimpan: hanya yang dinilai bersama putaran itu', () => {
        const others = [arrival('lama'), arrival('baru', { qcReceivedAt: at(7) })];
        expect(ids(round('r1', at(6)), others)).toEqual(['lama']);
        expect(ids(round('r2', null, { reQcSeq: 2 }), [...others, round('r1', at(6))])).toEqual(['baru']);
    });
});

describe('form susulan selama QC ulang berjalan', () => {
    type LockArgs = Parameters<typeof getQcEditLock>;
    const ticket = (extra: object = {}) => ({
        ticketNumber: 'TKT-1', status: 'OPEN' as const, sentToQcAt: null, rejectReason: null, closedAt: null, ...extra,
    });
    const sc = (receivedAt: Date | null = null) => ({
        warehouseHandoverAt: receivedAt, warehouseReceivedAt: receivedAt, scValidationStatus: receivedAt ? 'MATCHED' : 'PENDING',
    });
    const lock = (target: string, instructions: object[], rounds: CoverageShipment[] = [], itemExtra: object = {}) => {
        const item = {
            id: 'i1', previousItemId: null, currentGrade: 'GRADE_A', packingStatus: 'NOT_APPLICABLE', packerHandoverManifestId: null,
            outboundReleasedAt: null, investigations: [], instructions, ...itemExtra,
        };
        const shipments = [
            { ...main, ...sc(at(1)) },
            { ...arrival('s2'), ...sc() },
            ...rounds.map((r) => ({ _count: { inspectionRecords: r.rlInstruction?.qcDoneAt ? 1 : 0 }, ...sc(), ...r })),
        ].map((s) => ({ ...s, investigations: s.investigations ?? [], rlInstruction: s.rlInstruction ?? null }));
        const order = { ...sc(at(1)), returnItems: items, shipments };
        return getQcEditLock(item as unknown as LockArgs[0], order as unknown as LockArgs[1], target);
    };

    it('menunggu selama tiketnya aktif, dan terbuka lagi setelah ditolak atau dibatalkan', () => {
        expect(lock('s2', [])).toBeNull();
        expect(lock('s2', [ticket()])).toBe('Menunggu barang pertama dari SC (TKT-1).');
        expect(lock('s2', [ticket({ status: 'IN_PROGRESS' })])).toMatch(/Menunggu barang pertama/);
        for (const status of ['REJECTED', 'CANCELLED']) expect(lock('s2', [ticket({ status, closedAt: at(4) })])).toBeNull();
    });

    it('setelah barangnya di QC, yang diisi form QC ulangnya', () => {
        const sent = [ticket({ status: 'IN_PROGRESS', sentToQcAt: at(4) })];
        expect(lock('s2', sent, [round('r1', null)])).toMatch(/Isi Form QC 1 \(QC Ulang\) dulu/);
        expect(lock('r1', sent, [round('r1', null)])).toBeNull();
    });

    it('terkunci setelah hasilnya disimpan, baik disimpan maupun dikirim', () => {
        const done = [ticket({ status: 'DONE', sentToQcAt: at(4), closedAt: at(6) })];
        const shared = 'Paket ini sudah dinilai bersama Form QC 1 (QC Ulang).';
        expect(lock('s2', done, [round('r1', at(6))])).toBe(shared);
        expect(lock('s2', done, [round('r1', at(6))], { packingStatus: 'READY_TO_PACK', packerHandoverManifestId: 'm' })).toBe(shared);
        expect(lock('r1', done, [round('r1', at(6))])).toBeNull();
    });

    it('keterangan di antrean mengikuti tiketnya', () => {
        expect(reQcWait({ instructions: [ticket({ sentToQcAt: at(4), status: 'IN_PROGRESS' })] })).toMatch(/form QC Ulang \(TKT-1\)/);
        expect(reQcWait({ instructions: [ticket({ status: 'DONE' })] })).toBeNull();
        expect(reQcWait(undefined)).toBeNull();
    });
});
