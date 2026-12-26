import { describe, it, expect } from 'vitest';
import {
    canHandleInstruction,
    canManageInstruction,
    evaluateOutboundRelease,
    ineligibleReason,
    instructionInputSchema,
    nextExecutionStep,
} from '@/lib/rl-instruction';
import { detectRepeatShipmentContext } from '@/services/handover-service';
import { IMPORT_HEADERS, parseImportRows } from '@/lib/rl-instruction-xlsx';

const base = { returnItemId: 'i1', destinationName: 'Toko A', scheduledDate: '2026-12-30' };
const eligible = { handoverComplete: true, orderCancelled: false, released: false, underInvestigation: false, hasActiveTicket: false };

describe('Tiket instruksi RL', () => {
    it('hanya RL dan Super Admin yang boleh membuat, SC yang menangani', () => {
        expect(canManageInstruction('REVERSE_LOGISTIC')).toBe(true);
        expect(canManageInstruction('SUPER_ADMIN')).toBe(true);
        expect(canManageInstruction('OPERATOR')).toBe(false);
        expect(canHandleInstruction('OPERATOR')).toBe(true);
        expect(canHandleInstruction('REVERSE_LOGISTIC')).toBe(false);
    });

    it('pengiriman (termasuk IR) wajib tujuan dan tanggal pickup', () => {
        expect(instructionInputSchema.safeParse({ ...base, type: 'SEND_TO_WAREHOUSE_IR' }).success).toBe(true);
        expect(instructionInputSchema.safeParse({ returnItemId: 'i1', type: 'SEND_TO_WAREHOUSE_IR' }).success).toBe(false);
    });

    it('QC ulang wajib alasan, relokasi wajib alasan dan bin tujuan', () => {
        expect(instructionInputSchema.safeParse({ returnItemId: 'i1', type: 'RE_QC', reason: 'cek ulang' }).success).toBe(true);
        expect(instructionInputSchema.safeParse({ returnItemId: 'i1', type: 'RE_QC' }).success).toBe(false);
        expect(instructionInputSchema.safeParse({ returnItemId: 'i1', type: 'RELOCATION', reason: 'rapikan' }).success).toBe(false);
    });

    it('menolak barang yang sudah keluar, diinvestigasi, atau sudah punya tiket', () => {
        expect(ineligibleReason(eligible)).toBeNull();
        expect(ineligibleReason({ ...eligible, released: true })).toContain('keluar');
        expect(ineligibleReason({ ...eligible, underInvestigation: true })).toContain('investigasi');
        expect(ineligibleReason({ ...eligible, hasActiveTicket: true })).toContain('tiket');
    });

    it('outbound: tanpa instruksi HOLD, semua jenis pengiriman boleh lepas', () => {
        expect(evaluateOutboundRelease(null).outcome).toBe('HOLD_UNSCHEDULED');
        expect(evaluateOutboundRelease('RE_QC').outcome).toBe('HOLD_MISMATCH');
        for (const type of ['SEND_TO_SERVICE_CENTER', 'EXCHANGE_SUPPLIER', 'SEND_TO_CUSTOMER', 'SEND_TO_WAREHOUSE_IR'] as const) {
            expect(evaluateOutboundRelease(type).outcome).toBe('OK');
        }
    });
});

describe('Parser upload instruksi', () => {
    it('membaca baris template dan menandai yang bermasalah', () => {
        const rows = parseImportRows([
            IMPORT_HEADERS,
            ['RMA1', null, 'kirim ke merchant', 'Toko A', new Date('2026-12-30T00:00:00Z'), 'JNE', '001234', null, null],
            [null, null, null, null, null, null, null, null, null],
            ['RMA2', null, 'Lempar', null, null, null, null, null, null],
            [12345678901234567, null, 'QC Ulang', null, null, null, null, null, 'x'],
        ]);
        expect(rows).toHaveLength(3);
        expect(rows[0]).toMatchObject({ row: 2, type: 'SEND_TO_MERCHANT', scheduledDate: '2026-12-30', outboundAwb: '001234', error: undefined });
        expect(rows[1].error).toContain('tidak dikenal');
        expect(rows[2].error).toContain('Text');
    });

    it('menolak file yang bukan dari template', () => {
        expect(() => parseImportRows([['RMA', 'Tujuan']])).toThrow('template');
    });
});

describe('Eksekusi tiket oleh SC', () => {
    const t = { type: 'RE_QC', status: 'IN_PROGRESS', sentToQcAt: null, qcDoneAt: null, returnedByQc: false, inStorage: true } as const;

    it('QC ulang: serahkan, tunggu, lalu terima kembali', () => {
        expect(nextExecutionStep(t)).toBe('SEND_TO_QC');
        expect(nextExecutionStep({ ...t, sentToQcAt: new Date(), inStorage: false })).toBe('WAITING_QC');
        const done = { ...t, sentToQcAt: new Date(), qcDoneAt: new Date() };
        expect(nextExecutionStep(done)).toBe('WAITING_RETURN');
        expect(nextExecutionStep({ ...done, returnedByQc: true })).toBe('RECEIVE_FROM_QC');
    });

    it('relokasi dan pengiriman hanya untuk barang di storage dan tiket yang sudah diterima', () => {
        expect(nextExecutionStep({ ...t, type: 'RELOCATION' })).toBe('RELOCATE');
        expect(nextExecutionStep({ ...t, type: 'SEND_TO_WAREHOUSE_IR' })).toBe('HAND_TO_PACKER');
        expect(nextExecutionStep({ ...t, type: 'RELOCATION', inStorage: false })).toBeNull();
        expect(nextExecutionStep({ ...t, type: 'RELOCATION', status: 'OPEN' })).toBeNull();
    });

    it('menyarankan "pengganti tukar guling" setelah barang dikirim ke supplier', () => {
        const context = detectRepeatShipmentContext({ rmaNumber: 'R1', returnItems: [{ id: 'i1', previousItemId: null, instructions: [{ type: 'EXCHANGE_SUPPLIER' }] }] });
        expect(context.suggestedShipmentType).toBe('EXCHANGE_REPLACEMENT');
    });
});
