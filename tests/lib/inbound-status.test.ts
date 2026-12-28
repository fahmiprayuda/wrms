import { describe, it, expect } from 'vitest';
import { countByInboundStatus, getInboundStatus, isAwaitingQcHandover, isLegacyAwaitingQcHandover } from '@/lib/inbound-status';
import { startOfWibDay } from '@/lib/wib';

const at = new Date('2026-12-24T03:00:00Z');

describe('Status inbound', () => {
    it('mengikuti serah terima ke QC', () => {
        expect(getInboundStatus({ qcHandoverAt: null, qcReceivedAt: null })).toBe('AT_INBOUND');
        expect(getInboundStatus({ qcHandoverAt: at, qcReceivedAt: null })).toBe('HANDED_OVER_TO_QC');
        expect(getInboundStatus({ qcHandoverAt: at, qcReceivedAt: at })).toBe('RECEIVED_BY_QC');
        expect(getInboundStatus({ qcHandoverAt: null, qcReceivedAt: null, rejected: true })).toBe('REJECTED_BY_QC');
        expect(getInboundStatus({ qcHandoverAt: at, qcReceivedAt: null, rejected: true })).toBe('HANDED_OVER_TO_QC');
    });

    it('memakai status RMA hanya untuk data lama yang waktunya kosong', () => {
        const empty = { qcHandoverAt: null, qcReceivedAt: null };
        expect(getInboundStatus({ ...empty, legacyRmaStatus: 'RECEIVED' })).toBe('AT_INBOUND');
        expect(getInboundStatus({ ...empty, legacyRmaStatus: 'GRADED' })).toBe('RECEIVED_BY_QC');
        expect(getInboundStatus({ qcHandoverAt: at, qcReceivedAt: null, legacyRmaStatus: 'UNDER_INSPECTION' })).toBe('HANDED_OVER_TO_QC');
    });

    it('menghitung semua status, termasuk yang kosong', () => {
        expect(countByInboundStatus([{ status: 'AT_INBOUND' }, { status: 'AT_INBOUND' }, { status: 'RECEIVED_BY_QC' }])).toEqual({
            AT_INBOUND: 2,
            HANDED_OVER_TO_QC: 0,
            RECEIVED_BY_QC: 1,
            REJECTED_BY_QC: 0,
        });
    });

    it('batas pending adalah pukul 00.00 WIB hari ini', () => {
        const start = startOfWibDay(at);
        expect(new Date('2026-12-23T23:59:59+07:00') < start).toBe(true);
        expect(new Date('2026-12-24T00:00:00+07:00') < start).toBe(false);
    });
});

describe('paket yang bisa diserahkan ke QC (Issue #117)', () => {
    it('masih di Inbound, termasuk yang ditolak QC dan perlu dicari', () => {
        expect(isAwaitingQcHandover({ qcHandoverAt: null, qcRejections: [] })).toBe(true);
        expect(isAwaitingQcHandover({ qcHandoverAt: null, qcRejections: [{ arrivedShipmentId: null }] })).toBe(true);
        expect(isAwaitingQcHandover({ qcHandoverAt: at, qcRejections: [] })).toBe(false);
    });

    it('yang sudah digantikan kedatangan baru tinggal menunggu keputusan Lead', () => {
        expect(isAwaitingQcHandover({ qcHandoverAt: null, qcRejections: [{ arrivedShipmentId: 's2' }] })).toBe(false);
    });

    it('data lama hanya yang belum diproses sama sekali', () => {
        expect(isLegacyAwaitingQcHandover({ qcHandoverAt: null, status: 'RECEIVED' })).toBe(true);
        expect(isLegacyAwaitingQcHandover({ qcHandoverAt: null, status: 'GRADED' })).toBe(false);
        expect(isLegacyAwaitingQcHandover({ qcHandoverAt: at, status: 'RECEIVED' })).toBe(false);
    });
});
