import { describe, expect, it } from 'vitest';
import type { CoverageShipment } from '@/lib/re-qc-coverage';
import { defaultReQcReason, reQcRequestSchema, requestArrivalProblem, requestItemProblem, type ReQcRequestState } from '@/lib/re-qc-request';
import { RlInstructionService } from '@/services/rl-instruction-service';

const at = (hour: number) => new Date(Date.UTC(2027, 0, 5, hour));
const susulan: CoverageShipment = {
    id: 's2', shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2, qcReceivedAt: at(3), _count: { inspectionRecords: 0 },
};
const problem = (extra: Partial<CoverageShipment> = {}, others: CoverageShipment[] = []) => {
    const arrival = { ...susulan, ...extra };
    return requestArrivalProblem(arrival, { shipments: [arrival, ...others], returnItems: [{ id: 'i1', previousItemId: null }] }, 'i1');
};

describe('kedatangan yang bisa meminta QC Ulang (Issue #135)', () => {
    it('hanya paket susulan yang sudah di-scan dan belum dinilai', () => {
        expect(problem()).toBeNull();
        expect(problem({ shipmentType: 'MAIN' })).toMatch(/form paket susulan/);
        expect(problem({ qcReceivedAt: null })).toMatch(/belum di-scan/);
        expect(problem({ _count: { inspectionRecords: 1 } })).toMatch(/sudah dinilai/);
        expect(problem({ investigations: [{ status: 'OPEN', openedAt: at(4), resolvedAt: null }] })).toMatch(/dicari/);
    });

    it('susulan yang sudah dinilai bersama QC ulang tidak bisa meminta lagi', () => {
        const done = { id: 'r1', shipmentType: 'RE_QC', shipmentSeq: 2, rlInstruction: { returnItemId: 'i1', qcDoneAt: at(6) } };
        expect(problem({}, [done])).toMatch(/sudah dinilai/);
    });
});

describe('barang pertama yang bisa diminta QC Ulang', () => {
    const state = (extra: Partial<ReQcRequestState> = {}) => requestItemProblem({ ticket: null, ineligibleReason: null, boxmates: [], ...extra });

    it('tiket aktif disebut nomor dan jenisnya, dan didahulukan dari alasan lain', () => {
        expect(state()).toBeNull();
        expect(state({ ticket: { type: 'SEND_TO_MERCHANT', ticketNumber: 'TKT-9' }, ineligibleReason: 'Sudah punya tiket instruksi aktif.' }))
            .toBe('Barang pertama punya tiket TKT-9 (Kirim ke Merchant). Minta RL membatalkannya dulu.');
        expect(state({ ticket: { type: 'RE_QC', ticketNumber: 'TKT-9' } })).toBe('Sudah ada tiket QC Ulang TKT-9.');
        expect(state({ ineligibleReason: 'Posisi sekarang: Menunggu Putaway' })).toMatch(/Menunggu Putaway/);
    });

    it('isi box yang punya tiket jenis lain menahan permintaan; tiket QC Ulang tidak', () => {
        expect(state({ boxmates: [{ rmaNumber: 'RMA-2', ticket: null }, { rmaNumber: 'RMA-3', ticket: { type: 'RE_QC' } }] })).toBeNull();
        expect(state({ boxmates: [{ rmaNumber: 'RMA-2', ticket: { type: 'RELOCATION' } }] })).toMatch(/RMA-2 yang punya tiket Relokasi/);
    });
});

describe('isi permintaan', () => {
    it('alasan wajib, dan isian awalnya sudah lolos', () => {
        expect(reQcRequestSchema.safeParse({ shipmentId: 's2', reason: defaultReQcReason('JNE-2') }).success).toBe(true);
        expect(reQcRequestSchema.safeParse({ shipmentId: 's2', reason: '   ' }).success).toBe(false);
        expect(reQcRequestSchema.safeParse({ reason: 'cek ulang' }).success).toBe(false);
    });

    it('selain QC, Lead, dan Super Admin ditolak; QC tetap tidak bisa membuat tiket RL', async () => {
        for (const role of ['OPERATOR', 'REVERSE_LOGISTIC', null]) {
            await expect(RlInstructionService.requestReQc({ shipmentId: 's2', reason: 'cek ulang' }, 'u', role)).rejects.toThrow(/Hanya QC/);
        }
        await expect(RlInstructionService.createInstructions({ instructions: [] }, 'u', 'QC_INSPECTOR')).rejects.toThrow(/Reverse Logistic/);
    });
});
