import { describe, it, expect } from 'vitest';
import {
    resolveInvestigationTransition,
    allowsReQc,
    canPerformInvestigationAction,
    investigationActionSchema,
    deriveResponsibleParty,
    foundEvidenceProblem,
    investigationDesk,
    isActiveInvestigation,
    isArrivalInspected,
    matchMissingScan,
    missingPackageLock,
    missingReportBlock,
    packageCaseStatus,
    reportMissingSchema,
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

describe('penanggung jawab setelah Selesai Terima (Issue #85)', () => {
    const at = (m: number) => new Date(Date.UTC(2026, 11, 25, 8, m));
    const scan: CustodyEvent = { action: 'QC_MANIFEST_RECEIVED', performedById: 'budi', performedAt: at(1), receiveMethod: 'SCAN', qcManifestId: 'm1' };
    const close: CustodyEvent = { action: 'QC_HANDOVER_COMPLETED', performedById: 'dewi', performedAt: at(5), qcManifestId: 'm1' };

    it('yang menutup serah terima, walaupun yang men-scan orang lain', () => {
        expect(deriveResponsibleParty([scan, close])).toMatchObject({ userId: 'dewi', stage: 'QC_RECEIPT', lacksScanEvidence: false });
    });

    it('memakai petugas yang men-scan bila belum ditutup atau yang ditutup manifest lain', () => {
        expect(deriveResponsibleParty([scan]).userId).toBe('budi');
        expect(deriveResponsibleParty([scan, { ...close, qcManifestId: 'm2' }]).userId).toBe('budi');
    });

    it('barang yang sudah diterima Packer tetap tanggung jawab Packer walaupun manifest QC ditutup belakangan', () => {
        const packer: CustodyEvent = { action: 'PACKER_RECEIPT_CONFIRMED', performedById: 'pak', performedAt: at(3) };
        expect(deriveResponsibleParty([scan, packer, close])).toMatchObject({ userId: 'pak', stage: 'PACKER_RECEIPT' });
    });
});

describe('paket tidak ditemukan QC (Issue #85)', () => {
    const open = [{ status: 'OPEN' }];
    const lost = [{ status: 'CLOSED_LOST' }];

    it('hasil QC tidak bisa direvisi, dan ketemu tidak berarti ketinggalan saat diserahkan ke Packer', () => {
        const pending: InvestigationState = { status: 'PENDING_BAC', rootCause: 'NOT_FOUND' };
        expect(resolveInvestigationTransition(pending, 'FOUND_AT_QC', 'QC')).toEqual({ status: 'RESOLVED', rootCause: null });
        expect(() => resolveInvestigationTransition(pending, 'REQUEST_REQC', 'QC')).toThrow(/belum dinilai/);
    });

    it('ketemu butuh scan yang cocok, atau alasan bila barcode rusak', () => {
        const target = { rmaNumber: 'RMA1', awbs: ['AWB1'] };
        expect(foundEvidenceProblem({ scannedCode: 'awb1' }, target)).toBeNull();
        expect(foundEvidenceProblem({ scannedCode: 'RMA2', notes: 'barcode rusak' }, target)).toMatch(/tidak cocok/);
        expect(foundEvidenceProblem({}, target)).toMatch(/Scan paketnya/);
        expect(foundEvidenceProblem({ notes: 'barcode sobek' }, target)).toBeNull();
    });

    it('laporan wajib berisi catatan', () => {
        expect(reportMissingSchema.safeParse({ returnOrderId: 'o', notes: ' abc ' }).success).toBe(false);
        expect(reportMissingSchema.safeParse({ returnOrderId: 'o', shipmentId: null, notes: 'rak meja 2' }).success).toBe(true);
    });

    it('hanya paket yang sudah Selesai Terima, belum dinilai, dan belum punya kasus yang bisa dilaporkan', () => {
        const done = { manifestNumber: 'QC-1', completedAt: new Date() };
        const p = { rmaNumber: 'RMA1', qcReceivedAt: new Date(), manifest: done, inspected: false };
        expect(missingReportBlock(p)).toBeNull();
        expect(missingReportBlock({ ...p, manifest: null })).toBeNull();
        expect(missingReportBlock({ ...p, qcReceivedAt: null })).toMatch(/belum di-scan/);
        expect(missingReportBlock({ ...p, manifest: { ...done, completedAt: null } })).toMatch(/Selesai Terima/);
        expect(missingReportBlock({ ...p, inspected: true })).toMatch(/sudah dinilai/);
        expect(missingReportBlock({ ...p, investigations: open })).toMatch(/sedang diinvestigasi/);
        expect(missingReportBlock({ ...p, investigations: [{ status: 'RESOLVED' }] })).toBeNull();
        expect(missingPackageLock(lost)).toMatch(/hilang/);
    });

    it('hasil QC lama tanpa ID kedatangan milik kedatangan pertama', () => {
        const legacy = [{ shipmentId: null }];
        expect(isArrivalInspected(legacy, { id: 's1', shipmentSeq: 1, shipmentType: 'MAIN' })).toBe(true);
        expect(isArrivalInspected(legacy, { id: 's2', shipmentSeq: 2, shipmentType: 'SUPPLEMENTARY' })).toBe(false);
        expect(isArrivalInspected([{ shipmentId: 's2' }], { id: 's1', shipmentSeq: 1, shipmentType: 'MAIN' })).toBe(false);
    });

    it('barang tertahan bila paket yang membawanya tidak ada; paket susulan membawa barangnya sendiri (Issue #139)', () => {
        const item = { arrivalId: null, previousItemId: null, currentGrade: null };
        const main = (investigations?: { status: string }[]) => ({ id: 's1', shipmentType: 'MAIN', investigations });
        const extra = (investigations?: { status: string }[]) => ({ id: 's2', shipmentType: 'SUPPLEMENTARY', investigations });
        expect(packageCaseStatus(item, [main(open)])).toBe('OPEN');
        expect(packageCaseStatus(item, [main(), extra(lost)])).toBeNull();
        expect(packageCaseStatus(item, [main(lost), extra()])).toBe('CLOSED_LOST');
        expect(packageCaseStatus({ ...item, arrivalId: 's2' }, [main(), extra(open)])).toBe('OPEN');
        expect(packageCaseStatus({ ...item, currentGrade: 'A' }, [main(lost)])).toBeNull();
        expect(packageCaseStatus(item, [])).toBeNull();
        // Tanpa data barang, paket mana pun yang datang cukup untuk melengkapinya.
        expect(packageCaseStatus(null, [main(lost)])).toBe('CLOSED_LOST');
        expect(packageCaseStatus(null, [main(lost), extra()])).toBeNull();
    });

    it('barang yang datang lagi mengikuti kedatangan ulangnya, bukan kedatangan pertama', () => {
        const comeback = { arrivalId: 's2', previousItemId: 'i1', currentGrade: null };
        const main = { id: 's1', shipmentType: 'MAIN' };
        const back = (investigations?: { status: string }[]) => ({ id: 's2', shipmentType: 'RETURN_FROM_SC', investigations });
        expect(packageCaseStatus(comeback, [main, back(lost)])).toBe('CLOSED_LOST');
        expect(packageCaseStatus(comeback, [main, back()])).toBeNull();
        // Data lama belum mencatat kedatangannya.
        expect(packageCaseStatus({ ...comeback, arrivalId: null }, [main, back(lost)])).toBe('CLOSED_LOST');
    });

    it('scan mencocokkan paket yang dicari dan menolak kode yang bisa berarti paket lain', () => {
        const m = { investigationId: 'c1', rmaNumber: 'RMA1', awbs: ['AWB1'] };
        expect(matchMissingScan([m], [], 'rma1')).toEqual({ found: m });
        expect(matchMissingScan([m], [], 'RMA9')).toBeNull();
        expect(matchMissingScan([m], [{ rmaNumber: 'RMA1', trackingNumber: 'AWB2' }], 'RMA1')).toMatchObject({ problem: expect.stringContaining('Scan AWB') });
        expect(matchMissingScan([m], [{ rmaNumber: 'RMA1', trackingNumber: 'AWB2' }], 'AWB1')).toEqual({ found: m });
        expect(matchMissingScan([m], [{ rmaNumber: 'RMA2', trackingNumber: 'AWB1' }], 'AWB1')).toMatchObject({ problem: expect.stringContaining('Scan Kode RMA') });
    });
});

describe('barang hilang selama QC ulang (Issue #113)', () => {
    it('kasus rak diurus petugas gudang, kasus QC diurus QC, BAC tetap Warehouse Lead', () => {
        expect(canPerformInvestigationAction('OPERATOR', 'FOUND_AT_QC', 'PICKING')).toBe(true);
        expect(canPerformInvestigationAction('QC_INSPECTOR', 'FOUND_AT_QC', 'PICKING')).toBe(false);
        expect(canPerformInvestigationAction('OPERATOR', 'FOUND_AT_QC', 'RE_QC')).toBe(false);
        expect(canPerformInvestigationAction('QC_INSPECTOR', 'NOT_FOUND', 'RE_QC')).toBe(true);
        expect(canPerformInvestigationAction('OPERATOR', 'RECORD_BAC', 'PICKING')).toBe(false);
        expect(canPerformInvestigationAction('WAREHOUSE_LEAD', 'RECORD_BAC', 'PICKING')).toBe(true);
    });

    it('tidak ada hasil QC yang bisa direvisi', () => {
        for (const source of ['PICKING', 'RE_QC'] as const) {
            expect(() => resolveInvestigationTransition({ status: 'OPEN', rootCause: null }, 'REQUEST_REQC', source)).toThrow();
        }
    });

    it('bisa dilaporkan sebelum di-scan terima, tapi tidak setelah dinilai', () => {
        const p = { rmaNumber: 'RMA1', qcReceivedAt: null, manifest: null, inspected: false, reQc: true };
        expect(missingReportBlock(p)).toBeNull();
        expect(missingReportBlock({ ...p, inspected: true })).toMatch(/sudah dinilai/);
    });

    it('hasil QC lama tanpa ID kedatangan bukan milik putaran QC ulang', () => {
        expect(isArrivalInspected([{ shipmentId: null }], { id: 'r1', shipmentSeq: 1, shipmentType: 'RE_QC' })).toBe(false);
    });

    it('penanggung jawab adalah petugas SC yang mengambilnya, lalu QC setelah scan terima', () => {
        const at = (h: number) => new Date(`2026-12-28T0${h}:00:00Z`);
        const oldReceipt: CustodyEvent = { action: 'QC_MANIFEST_RECEIVED', performedById: 'qc-lama', performedAt: at(1), receiveMethod: 'SCAN' };
        const picked: CustodyEvent = { action: 'RE_QC_SENT_TO_QC', performedById: 'sc', performedAt: at(3), receiveMethod: 'MANUAL' };
        expect(deriveResponsibleParty([oldReceipt, picked])).toMatchObject({ userId: 'sc', stage: 'SC_PICKING', lacksScanEvidence: true });
        const received: CustodyEvent = { ...oldReceipt, performedById: 'qc', performedAt: at(4) };
        expect(deriveResponsibleParty([oldReceipt, picked, received])).toMatchObject({ userId: 'qc', stage: 'QC_RECEIPT' });
    });
});

describe('siapa yang mengerjakan kasusnya (Issue #117)', () => {
    it('pencarian dikerjakan yang kehilangan barangnya', () => {
        expect(investigationDesk({ ...open, source: 'PICKING' })).toBe('SC');
        for (const source of ['PACKER', 'QC', 'RE_QC'] as const) expect(investigationDesk({ ...open, source })).toBe('QC');
    });

    it('revisi hasil QC hanya dihitung di Pending QC Queue', () => {
        expect(investigationDesk({ status: 'OPEN', rootCause: 'QC_INPUT_ERROR', source: 'PACKER' })).toBe('QC_QUEUE');
    });

    it('nomor BAC menunggu Lead, dari mana pun kasusnya', () => {
        for (const source of ['PACKER', 'PICKING'] as const) {
            expect(investigationDesk({ status: 'PENDING_BAC', rootCause: 'NOT_FOUND', source })).toBe('LEAD');
        }
    });

    it('kasus yang sudah ditutup tidak dikerjakan siapa pun', () => {
        expect(investigationDesk({ status: 'RESOLVED', rootCause: 'MISSED_HANDOVER', source: 'PACKER' })).toBeNull();
        expect(investigationDesk({ status: 'CLOSED_LOST', rootCause: 'NOT_FOUND', source: 'PICKING' })).toBeNull();
    });
});
