import { describe, it, expect } from 'vitest';
import { getPresence } from '@/lib/presence';
import { filterStorage, initialsOf, mergeQcProgress, summarizeFlow, type FlowItem } from '@/lib/dashboard';

const item = (stage: FlowItem['stage'], dispositionType: string | null = null, instructionType: string | null = null) => ({
    stage,
    qcReceivedAt: null,
    reQc: null,
    dispositionType,
    instructionType,
});

const today = new Date('2026-12-25T00:00:00+07:00');
const at = (time: string) => new Date(`2026-12-${time}+07:00`);

describe('summarizeFlow', () => {
    it('membedakan barang yang menunggu diterima, belum diproses, dan menunggu kembali ke SC', () => {
        const { inQc, qc } = summarizeFlow([
            item('QC'),
            { ...item('QC'), qcReceivedAt: at('25T08:00:00') },
            { ...item('QC'), qcReceivedAt: at('24T23:59:00') },
            { ...item('QC'), qcReceivedAt: at('20T08:00:00'), reQc: { sentToQcAt: at('25T09:00:00'), qcDoneAt: null } },
            { ...item('QC'), qcReceivedAt: at('20T08:00:00'), reQc: { sentToQcAt: at('25T09:00:00'), qcDoneAt: at('25T10:00:00') } },
        ], today);
        expect(inQc).toBe(5);
        expect(qc).toEqual({ waitingReceipt: 1, pending: 3, carriedOver: 1, waitingReturn: 1 });
    });

    it('menghitung per tahap dan mengabaikan barang yang sudah tersimpan', () => {
        const flow = summarizeFlow([
            item('QC'),
            item('WAITING_SC'),
            item('WAITING_PUTAWAY'),
            item('WAITING_PUTAWAY'),
            item('STORED', 'RESTOCK'),
            item('INBOUND'),
        ], today);
        expect(flow).toMatchObject({ inQc: 1, waitingSc: 1, waitingPutaway: 2, shipOut: { merchant: 0, customer: 0, other: 0 } });
    });

    it('memakai instruksi RL sebagai tujuan, lalu keputusan QC bila belum ada', () => {
        const { shipOut } = summarizeFlow([
            item('PACKER', 'RETURN_TO_MERCHANT'),
            item('OUTBOUND', 'RETURN_TO_MERCHANT', 'SEND_TO_CUSTOMER'),
            item('OUTBOUND', 'RESTOCK', 'EXCHANGE_SUPPLIER'),
        ], today);
        expect(shipOut).toEqual({ merchant: 1, customer: 1, other: 1 });
    });
});

describe('mergeQcProgress', () => {
    it('menampilkan semua petugas, yang online lebih dulu, beserta peran lain yang ikut memeriksa', () => {
        const now = at('25T10:00:00');
        const offline = { lastSeenAt: null };
        const result = mergeQcProgress(
            [{ id: 'a', name: 'Ani', lastSeenAt: at('25T09:59:00') }, { id: 'b', name: 'Budi', ...offline }, { id: 'c', name: 'Cici', ...offline }],
            [{ id: 'b', name: 'Budi', done: 3, ...offline }, { id: 'x', name: 'Lead', done: 1, ...offline }],
            now
        );
        expect(result.map((p) => [p.name, p.done, p.online])).toEqual([
            ['Ani', 0, true], ['Budi', 3, false], ['Lead', 1, false], ['Cici', 0, false],
        ]);
    });
});

describe('getPresence', () => {
    const now = at('25T10:00:00');
    it('online selama ping masih baru, lalu menampilkan waktu terakhir aktif', () => {
        expect(getPresence(at('25T09:58:00'), now)).toEqual({ online: true, label: 'Online' });
        expect(getPresence(at('25T09:24:00'), now)).toEqual({ online: false, label: 'Offline · terakhir 09.24' });
        expect(getPresence(at('24T09:24:00'), now)).toEqual({ online: false, label: 'Offline · terakhir 24 Des' });
        expect(getPresence(null, now)).toEqual({ online: false, label: 'Offline' });
    });
});

describe('tampilan dashboard', () => {
    it('mengambil inisial dari satu atau beberapa kata', () => {
        expect(initialsOf('Dewi QC Specialist')).toBe('DQ');
        expect(initialsOf(' budi ')).toBe('BU');
    });

    it('memfilter kategori terisi dan kosong', () => {
        const storage = [{ occupied: 0 }, { occupied: 3 }];
        expect(filterStorage(storage, 'ALL')).toHaveLength(2);
        expect(filterStorage(storage, 'FILLED')).toEqual([{ occupied: 3 }]);
        expect(filterStorage(storage, 'EMPTY')).toEqual([{ occupied: 0 }]);
    });
});
