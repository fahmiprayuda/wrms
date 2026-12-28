import { describe, it, expect } from 'vitest';
import { awaitingScanRows, isReadyToComplete, qcReceiveSchema, scannedCodeMatches } from '@/lib/qc-receive';

describe('qcReceiveSchema (penerimaan QC wajib scan)', () => {
    it('SCAN valid: ada target + kode scan', () => {
        expect(qcReceiveSchema.safeParse({ orderIds: ['o1'], method: 'SCAN', scannedCode: 'RMA-001' }).success).toBe(true);
        expect(qcReceiveSchema.safeParse({ shipmentIds: ['s1'], method: 'SCAN', scannedCode: 'AWB123' }).success).toBe(true);
    });

    it('SCAN tanpa kode scan ditolak', () => {
        expect(qcReceiveSchema.safeParse({ orderIds: ['o1'], method: 'SCAN' }).success).toBe(false);
    });

    it('MANUAL wajib alasan minimal 5 karakter', () => {
        expect(qcReceiveSchema.safeParse({ orderIds: ['o1'], method: 'MANUAL' }).success).toBe(false);
        expect(qcReceiveSchema.safeParse({ orderIds: ['o1'], method: 'MANUAL', manualReason: 'rusak' }).success).toBe(true);
        expect(qcReceiveSchema.safeParse({ orderIds: ['o1'], method: 'MANUAL', manualReason: 'abc' }).success).toBe(false);
    });

    it('payload lama tanpa method (centang massal) ditolak', () => {
        expect(qcReceiveSchema.safeParse({ orderIds: ['o1'] }).success).toBe(false);
        expect(qcReceiveSchema.safeParse({ shipmentIds: ['s1'], orderIds: ['o1'] }).success).toBe(false);
    });

    it('tanpa target paket/RMA ditolak', () => {
        expect(qcReceiveSchema.safeParse({ method: 'SCAN', scannedCode: 'RMA-001' }).success).toBe(false);
        expect(qcReceiveSchema.safeParse({ shipmentIds: [], orderIds: [], method: 'SCAN', scannedCode: 'RMA-001' }).success).toBe(false);
    });
});

describe('scannedCodeMatches', () => {
    const target = { rmaNumber: 'RMA-20261209-0001', trackingNumber: 'JP1234567890' };

    it('cocok dengan nomor RMA atau resi, tanpa peka huruf besar/kecil dan spasi', () => {
        expect(scannedCodeMatches('rma-20261209-0001', target)).toBe(true);
        expect(scannedCodeMatches('  JP1234567890 ', target)).toBe(true);
        expect(scannedCodeMatches('jp1234567890', target)).toBe(true);
    });

    it('kode lain, kosong, atau mirip tapi tidak sama ditolak', () => {
        expect(scannedCodeMatches('RMA-20261209-0002', target)).toBe(false);
        expect(scannedCodeMatches('JP123456789', target)).toBe(false);
        expect(scannedCodeMatches('', target)).toBe(false);
        expect(scannedCodeMatches('   ', { rmaNumber: 'X', trackingNumber: '' })).toBe(false);
    });

    it('resi null/undefined tidak membuat kode kosong dianggap cocok', () => {
        expect(scannedCodeMatches('', { rmaNumber: 'X', trackingNumber: null })).toBe(false);
    });
});

describe('sisa pekerjaan satu manifest (Issue #117)', () => {
    const at = new Date('2026-12-28T03:00:00Z');
    const manifest = (rows: { qcReceivedAt: Date | null; missing?: boolean }[], extra = {}) => ({
        completedAt: null, returnShipments: rows, returnOrders: [], ...extra,
    });

    it('menghitung paket yang belum di-scan, termasuk data lama, tanpa yang sedang dicari', () => {
        const rows = [{ qcReceivedAt: null }, { qcReceivedAt: at }, { qcReceivedAt: null, missing: true }];
        expect(awaitingScanRows(manifest(rows))).toHaveLength(1);
        expect(awaitingScanRows(manifest(rows, { returnOrders: [{ qcReceivedAt: null }] }))).toHaveLength(2);
    });

    it('siap ditutup setelah semua paketnya di-scan dan belum ditutup', () => {
        expect(isReadyToComplete(manifest([{ qcReceivedAt: at }]))).toBe(true);
        expect(isReadyToComplete(manifest([{ qcReceivedAt: at }, { qcReceivedAt: null }]))).toBe(false);
        expect(isReadyToComplete(manifest([{ qcReceivedAt: at }], { completedAt: at }))).toBe(false);
    });

    it('surat jalan QC ulang tidak punya langkah Selesai Terima', () => {
        expect(isReadyToComplete(manifest([{ qcReceivedAt: at }], { reQc: true }))).toBe(false);
    });
});
