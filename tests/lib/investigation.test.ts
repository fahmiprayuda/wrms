import { describe, it, expect } from 'vitest';
import {
    resolveInvestigationTransition,
    allowsReQc,
    canPerformInvestigationAction,
    investigationActionSchema,
    deriveResponsibleParty,
    isActiveInvestigation,
    type CustodyEvent,
    type InvestigationState,
} from '@/lib/investigation';

const open: InvestigationState = { status: 'OPEN', rootCause: null };

describe('resolveInvestigationTransition', () => {
    it('kasus 1: FOUND_AT_QC dari OPEN -> RESOLVED / MISSED_HANDOVER', () => {
        expect(resolveInvestigationTransition(open, 'FOUND_AT_QC')).toEqual({
            status: 'RESOLVED',
            rootCause: 'MISSED_HANDOVER',
        });
    });

    it('kasus 2: REQUEST_REQC tetap OPEN dengan rootCause QC_INPUT_ERROR (menunggu re-QC)', () => {
        expect(resolveInvestigationTransition(open, 'REQUEST_REQC')).toEqual({
            status: 'OPEN',
            rootCause: 'QC_INPUT_ERROR',
        });
    });

    it('kasus 2: COMPLETE_REQC hanya sah dari OPEN + QC_INPUT_ERROR', () => {
        const awaiting: InvestigationState = { status: 'OPEN', rootCause: 'QC_INPUT_ERROR' };
        expect(resolveInvestigationTransition(awaiting, 'COMPLETE_REQC')).toEqual({
            status: 'RESOLVED',
            rootCause: 'QC_INPUT_ERROR',
        });
        expect(() => resolveInvestigationTransition(open, 'COMPLETE_REQC')).toThrow(/dibuka untuk revisi/);
    });

    it('kasus 3: NOT_FOUND dari OPEN -> PENDING_BAC; tidak sah dari PENDING_BAC', () => {
        const pending = resolveInvestigationTransition(open, 'NOT_FOUND');
        expect(pending).toEqual({ status: 'PENDING_BAC', rootCause: 'NOT_FOUND' });
        expect(() => resolveInvestigationTransition(pending, 'NOT_FOUND')).toThrow(/OPEN/);
    });

    it('RECORD_BAC hanya dari PENDING_BAC -> CLOSED_LOST', () => {
        expect(() => resolveInvestigationTransition(open, 'RECORD_BAC')).toThrow(/PENDING_BAC/);
        expect(
            resolveInvestigationTransition({ status: 'PENDING_BAC', rootCause: 'NOT_FOUND' }, 'RECORD_BAC')
        ).toEqual({ status: 'CLOSED_LOST', rootCause: 'NOT_FOUND' });
    });

    it('barang yang ketemu lagi sebelum BAC: PENDING_BAC bisa dibuka ke kasus 1 atau 2', () => {
        const pending: InvestigationState = { status: 'PENDING_BAC', rootCause: 'NOT_FOUND' };
        expect(resolveInvestigationTransition(pending, 'FOUND_AT_QC').status).toBe('RESOLVED');
        expect(resolveInvestigationTransition(pending, 'REQUEST_REQC')).toEqual({
            status: 'OPEN',
            rootCause: 'QC_INPUT_ERROR',
        });
    });

    it('status final (RESOLVED / CLOSED_LOST) tidak bisa diubah lagi', () => {
        for (const status of ['RESOLVED', 'CLOSED_LOST'] as const) {
            for (const action of ['FOUND_AT_QC', 'REQUEST_REQC', 'NOT_FOUND', 'RECORD_BAC'] as const) {
                expect(() => resolveInvestigationTransition({ status, rootCause: null }, action)).toThrow(
                    /sudah ditutup/
                );
            }
        }
    });
});

describe('allowsReQc & isActiveInvestigation', () => {
    it('re-QC hanya diizinkan saat OPEN + QC_INPUT_ERROR', () => {
        expect(allowsReQc({ status: 'OPEN', rootCause: 'QC_INPUT_ERROR' })).toBe(true);
        expect(allowsReQc({ status: 'OPEN', rootCause: null })).toBe(false);
        expect(allowsReQc({ status: 'PENDING_BAC', rootCause: 'NOT_FOUND' })).toBe(false);
        expect(allowsReQc({ status: 'CLOSED_LOST', rootCause: 'NOT_FOUND' })).toBe(false);
    });

    it('OPEN dan PENDING_BAC dianggap aktif', () => {
        expect(isActiveInvestigation('OPEN')).toBe(true);
        expect(isActiveInvestigation('PENDING_BAC')).toBe(true);
        expect(isActiveInvestigation('RESOLVED')).toBe(false);
        expect(isActiveInvestigation('CLOSED_LOST')).toBe(false);
    });
});

describe('canPerformInvestigationAction (hak akses)', () => {
    it('QC Inspector boleh kasus 1-3 tapi tidak boleh mencatat BAC', () => {
        for (const a of ['FOUND_AT_QC', 'REQUEST_REQC', 'NOT_FOUND'] as const) {
            expect(canPerformInvestigationAction('QC_INSPECTOR', a)).toBe(true);
        }
        expect(canPerformInvestigationAction('QC_INSPECTOR', 'RECORD_BAC')).toBe(false);
    });

    it('Warehouse Lead dan Super Admin boleh mencatat BAC', () => {
        expect(canPerformInvestigationAction('WAREHOUSE_LEAD', 'RECORD_BAC')).toBe(true);
        expect(canPerformInvestigationAction('SUPER_ADMIN', 'RECORD_BAC')).toBe(true);
    });

    it('Operator, peran kosong, dan peran tak dikenal ditolak', () => {
        expect(canPerformInvestigationAction('OPERATOR', 'FOUND_AT_QC')).toBe(false);
        expect(canPerformInvestigationAction(null, 'FOUND_AT_QC')).toBe(false);
        expect(canPerformInvestigationAction(undefined, 'RECORD_BAC')).toBe(false);
        expect(canPerformInvestigationAction('HACKER', 'RECORD_BAC')).toBe(false);
    });
});

describe('investigationActionSchema', () => {
    it('NOT_FOUND wajib catatan pencarian minimal 5 karakter', () => {
        expect(investigationActionSchema.safeParse({ investigationId: 'i', action: 'NOT_FOUND' }).success).toBe(false);
        expect(
            investigationActionSchema.safeParse({ investigationId: 'i', action: 'NOT_FOUND', notes: 'abc' }).success
        ).toBe(false);
        expect(
            investigationActionSchema.safeParse({ investigationId: 'i', action: 'NOT_FOUND', notes: 'Sudah dicari semua rak' })
                .success
        ).toBe(true);
    });

    it('RECORD_BAC wajib nomor BAC minimal 3 karakter', () => {
        expect(investigationActionSchema.safeParse({ investigationId: 'i', action: 'RECORD_BAC' }).success).toBe(false);
        expect(
            investigationActionSchema.safeParse({ investigationId: 'i', action: 'RECORD_BAC', bacNumber: 'BAC-001' }).success
        ).toBe(true);
    });

    it('FOUND_AT_QC dan REQUEST_REQC boleh tanpa catatan; aksi tak dikenal ditolak', () => {
        expect(investigationActionSchema.safeParse({ investigationId: 'i', action: 'FOUND_AT_QC' }).success).toBe(true);
        expect(investigationActionSchema.safeParse({ investigationId: 'i', action: 'REQUEST_REQC' }).success).toBe(true);
        expect(investigationActionSchema.safeParse({ investigationId: 'i', action: 'COMPLETE_REQC' }).success).toBe(false);
        expect(investigationActionSchema.safeParse({ action: 'FOUND_AT_QC' }).success).toBe(false);
    });
});

describe('deriveResponsibleParty (penerima terakhir yang mengonfirmasi fisik)', () => {
    const t = (mins: number) => new Date(Date.UTC(2026, 11, 9, 8, mins));
    const ev = (action: string, userId: string, mins: number, receiveMethod?: 'SCAN' | 'MANUAL' | null): CustodyEvent => ({
        action,
        performedById: userId,
        performedByName: userId.toUpperCase(),
        performedAt: t(mins),
        receiveMethod,
    });

    it('penanggung jawab = penerima QC dari Inbound; scan -> ada bukti scan', () => {
        const r = deriveResponsibleParty([
            ev('INBOUND_REGISTERED', 'inb', 0),
            ev('HANDOVER_TO_QC', 'inb', 1),
            ev('QC_MANIFEST_RECEIVED', 'qc1', 2, 'SCAN'),
            ev('HANDOVER_TO_PACKER', 'qc2', 3),
        ]);
        expect(r).toMatchObject({ userId: 'qc1', stage: 'QC_RECEIPT', lacksScanEvidence: false, incompleteChain: false });
    });

    it('penerimaan QC MANUAL atau tanpa catatan metode ditandai tanpa bukti scan', () => {
        expect(deriveResponsibleParty([ev('QC_MANIFEST_RECEIVED', 'qc1', 2, 'MANUAL')]).lacksScanEvidence).toBe(true);
        expect(deriveResponsibleParty([ev('QC_MANIFEST_RECEIVED', 'qc1', 2, null)]).lacksScanEvidence).toBe(true);
    });

    it('bila ada beberapa penerimaan, yang TERAKHIR yang bertanggung jawab (urutan input diabaikan)', () => {
        const r = deriveResponsibleParty([
            ev('QC_MANIFEST_RECEIVED', 'qcB', 10, 'SCAN'),
            ev('QC_MANIFEST_RECEIVED', 'qcA', 2, 'SCAN'),
        ]);
        expect(r.userId).toBe('qcB');
    });

    it('penerimaan fisik oleh Packer menggeser tanggung jawab ke Packer', () => {
        const r = deriveResponsibleParty([
            ev('QC_MANIFEST_RECEIVED', 'qc1', 2, 'SCAN'),
            ev('PACKER_RECEIPT_CONFIRMED', 'pck', 5),
        ]);
        expect(r).toMatchObject({ userId: 'pck', stage: 'PACKER_RECEIPT', lacksScanEvidence: false });
    });

    it('tanpa penerimaan fisik: fallback ke serah terima Inbound, rantai ditandai tidak lengkap', () => {
        const r = deriveResponsibleParty([ev('INBOUND_REGISTERED', 'inb', 0), ev('HANDOVER_TO_QC', 'inb2', 1)]);
        expect(r).toMatchObject({ userId: 'inb2', stage: 'INBOUND_HANDOVER', incompleteChain: true, lacksScanEvidence: true });
    });

    it('tanpa event sama sekali: tidak ada penanggung jawab, rantai tidak lengkap', () => {
        expect(deriveResponsibleParty([])).toMatchObject({ userId: null, stage: null, incompleteChain: true });
    });
});
