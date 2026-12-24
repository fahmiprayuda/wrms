import { describe, it, expect } from 'vitest';
import { getItemPosition, type PositionInput } from '@/lib/item-position';

const base: PositionInput = {
    packingStatus: 'NOT_APPLICABLE',
    reconciliationStatus: 'NOT_APPLICABLE',
    bin: null,
    graded: false,
    sentToQc: false,
    waitingPutaway: false,
    investigationStatus: null,
    reQc: null,
};
const label = (over: Partial<PositionInput>) => getItemPosition({ ...base, ...over }).label;
const staging = { code: 'BIN-IB-001', binType: 'INBOUND_STAGING' };
const rack = { code: 'RS-01-01-01', binType: 'RESTOCK' };

describe('getItemPosition', () => {
    it('mengikuti tahap proses sebelum disimpan', () => {
        expect(label({})).toBe('Inbound');
        expect(label({ bin: staging })).toBe('Inbound · BIN-IB-001');
        expect(label({ sentToQc: true })).toBe('QC');
        expect(label({ sentToQc: true, graded: true })).toBe('Menunggu SC');
        expect(label({ sentToQc: true, graded: true, waitingPutaway: true })).toBe('Menunggu Putaway');
    });

    it('tidak menganggap bin staging inbound sebagai penyimpanan', () => {
        expect(label({ bin: staging, sentToQc: true })).toBe('QC');
        expect(label({ bin: rack, sentToQc: true, graded: true })).toBe('RS-01-01-01');
    });

    it('mendahulukan jalur Packer dan Outbound di atas bin yang tercatat', () => {
        const bin = { code: 'BIN-OS-001', binType: 'OUTBOUND_STAGING' };
        expect(label({ packingStatus: 'PENDING_PACKING' })).toBe('Antrean Packer');
        expect(label({ packingStatus: 'READY_TO_PACK', bin })).toBe('Packer');
        expect(label({ packingStatus: 'PACKED', bin })).toBe('Packer (sudah dikemas)');
        expect(label({ packingStatus: 'HANDED_TO_OUTBOUND', bin })).toBe('Outbound');
        expect(label({ packingStatus: 'HANDED_TO_OUTBOUND', reconciliationStatus: 'HOLD_MISMATCH' })).toBe('Outbound (HOLD)');
    });

    it('menampilkan QC ulang sampai diserahkan kembali ke SC', () => {
        const sent = { sentToQcAt: new Date(), qcDoneAt: null, returnedByQc: false };
        const item = { graded: true, sentToQc: true };
        expect(label({ ...item, reQc: sent })).toBe('QC (QC ulang)');
        expect(label({ ...item, reQc: { ...sent, qcDoneAt: new Date() } })).toBe('QC (menunggu diserahkan ke SC)');
        expect(label({ ...item, reQc: { ...sent, qcDoneAt: new Date(), returnedByQc: true } })).toBe('Menunggu SC');
    });

    it('menandai barang yang diinvestigasi atau hilang', () => {
        expect(label({ investigationStatus: 'OPEN', packingStatus: 'PENDING_PACKING' })).toBe('Investigasi');
        expect(label({ investigationStatus: 'CLOSED_LOST' })).toBe('Hilang');
    });
});
