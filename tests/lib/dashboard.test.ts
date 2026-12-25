import { describe, it, expect } from 'vitest';
import { mergeQcProgress, summarizeFlow, type FlowItem } from '@/lib/dashboard';

const item = (stage: FlowItem['stage'], dispositionType: string | null = null, instructionType: string | null = null) => ({
    stage,
    dispositionType,
    instructionType,
});

describe('summarizeFlow', () => {
    it('menghitung per tahap dan mengabaikan barang yang sudah tersimpan', () => {
        const flow = summarizeFlow([
            item('QC'),
            item('WAITING_SC'),
            item('WAITING_PUTAWAY'),
            item('WAITING_PUTAWAY'),
            item('STORED', 'RESTOCK'),
            item('INBOUND'),
        ]);
        expect(flow).toEqual({ inQc: 1, waitingSc: 1, waitingPutaway: 2, shipOut: { merchant: 0, customer: 0, other: 0 } });
    });

    it('memakai instruksi RL sebagai tujuan, lalu keputusan QC bila belum ada', () => {
        const { shipOut } = summarizeFlow([
            item('PACKER', 'RETURN_TO_MERCHANT'),
            item('OUTBOUND', 'RETURN_TO_MERCHANT', 'SEND_TO_CUSTOMER'),
            item('OUTBOUND', 'RESTOCK', 'EXCHANGE_SUPPLIER'),
        ]);
        expect(shipOut).toEqual({ merchant: 1, customer: 1, other: 1 });
    });
});

describe('mergeQcProgress', () => {
    it('menampilkan petugas yang belum mulai dan peran lain yang ikut memeriksa', () => {
        const inspectors = [{ id: 'a', name: 'Ani' }, { id: 'b', name: 'Budi' }];
        expect(mergeQcProgress(inspectors, [{ id: 'b', name: 'Budi', done: 3 }, { id: 'x', name: 'Lead', done: 1 }])).toEqual([
            { id: 'b', name: 'Budi', done: 3 },
            { id: 'x', name: 'Lead', done: 1 },
            { id: 'a', name: 'Ani', done: 0 },
        ]);
    });
});
