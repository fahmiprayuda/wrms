import { describe, expect, it } from 'vitest';
import type { CoverageShipment, MergeTicket } from '@/lib/re-qc-coverage';
import { defaultReQcReason, MAX_REASON_LENGTH, reQcRequestSchema, requestArrivalProblem, requestItemProblem, type ReQcRequestState } from '@/lib/re-qc-request';
import { RlInstructionService } from '@/services/rl-instruction-service';

const at = (hour: number) => new Date(Date.UTC(2027, 0, 5, hour));
const ticket: MergeTicket = { id: 't1', ticketNumber: 'TKT-1', status: 'OPEN', sentToQcAt: null, qcDoneAt: null, returnItemId: 'i1' };
const problem = (extra: Partial<CoverageShipment> = {}) =>
    requestArrivalProblem({
        id: 's2', shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2, qcReceivedAt: at(3), _count: { inspectionRecords: 0 }, ...extra,
    });

describe('form yang bisa meminta QC Ulang (Issue #135, #139)', () => {
    it('hanya form yang paketnya sudah di-scan dan belum dinilai', () => {
        expect(problem()).toBeNull();
        expect(problem({ shipmentType: 'RETURN_FROM_MP' })).toBeNull();
        expect(problem({ qcReceivedAt: null })).toMatch(/belum di-scan/);
        expect(problem({ _count: { inspectionRecords: 1 } })).toMatch(/sudah dinilai/);
        expect(problem({ investigations: [{ status: 'OPEN' }] })).toMatch(/dicari/);
    });

    it('permintaannya tidak bisa diulang selama tiketnya berjalan, tetapi bisa setelah ditolak SC', () => {
        expect(problem({ mergeTicket: ticket })).toMatch(/Menunggu barang sebelumnya/);
        expect(problem({ mergeTicket: { ...ticket, status: 'DONE', qcDoneAt: at(6) } })).toMatch(/sudah dinilai/);
        expect(problem({ mergeTicket: { ...ticket, status: 'REJECTED' } })).toBeNull();
    });
});

describe('barang yang bisa diminta turun', () => {
    const state = (extra: Partial<ReQcRequestState> = {}) =>
        requestItemProblem({ ticket: null, ineligibleReason: null, merging: false, boxmates: [], ...extra });

    it('tiket lain disebut nomor dan jenisnya; tiket QC Ulang yang sudah berjalan boleh diikuti', () => {
        expect(state()).toBeNull();
        expect(state({ ticket: { type: 'SEND_TO_MERCHANT', ticketNumber: 'TKT-9' }, ineligibleReason: 'Sudah punya tiket instruksi aktif.' }))
            .toBe('Barang ini punya tiket TKT-9 (Kirim ke Merchant). Minta RL membatalkannya dulu.');
        expect(state({ ticket: { type: 'RE_QC', ticketNumber: 'TKT-9' }, ineligibleReason: 'Sudah punya tiket instruksi aktif.' })).toBeNull();
        expect(state({ ineligibleReason: 'Posisi sekarang: Menunggu Putaway' })).toMatch(/Menunggu Putaway/);
    });

    it('barang yang sendirinya sedang menunggu disatukan tidak bisa diminta', () => {
        expect(state({ merging: true, ticket: { type: 'RE_QC', ticketNumber: 'TKT-9' } })).toMatch(/sedang menunggu disatukan/);
    });

    it('isi box yang punya tiket jenis lain menahan permintaan; tiket QC Ulang tidak', () => {
        expect(state({ boxmates: [{ rmaNumber: 'RMA-2', ticket: null }, { rmaNumber: 'RMA-3', ticket: { type: 'RE_QC' } }] })).toBeNull();
        expect(state({ boxmates: [{ rmaNumber: 'RMA-2', ticket: { type: 'RELOCATION' } }] })).toMatch(/RMA-2 yang punya tiket Relokasi/);
    });
});

describe('isi permintaan', () => {
    const request = { shipmentId: 's2', returnItemId: 'i1', reason: 'cek ulang' };

    it('form, barang, dan alasan wajib', () => {
        expect(reQcRequestSchema.safeParse(request).success).toBe(true);
        expect(reQcRequestSchema.safeParse({ ...request, reason: '   ' }).success).toBe(false);
        expect(reQcRequestSchema.safeParse({ ...request, returnItemId: undefined }).success).toBe(false);
        expect(reQcRequestSchema.safeParse({ ...request, shipmentId: undefined }).success).toBe(false);
    });

    it('isian awalnya menyebut yang sudah diisi di form, dan selalu lolos', () => {
        expect(defaultReQcReason('JNE-2')).toBe('Paket JNE-2 sudah datang. Periksa bersama barang sebelumnya.');
        const filled = defaultReQcReason('JNE-2', { content: 'Kelengkapan', quantity: ' 1 ', storage: 'Keep Log (rak LOG-01-01-01)', notes: 'charger' });
        expect(filled).toBe('Paket JNE-2 (Kelengkapan, 1 qty) sudah datang. Satukan dengan barang yang sudah ada di Keep Log (rak LOG-01-01-01). Catatan QC: charger');
        const long = defaultReQcReason('JNE-2', { notes: 'x'.repeat(600) });
        expect(long).toHaveLength(MAX_REASON_LENGTH);
        for (const reason of [defaultReQcReason('JNE-2'), filled, long]) expect(reQcRequestSchema.safeParse({ ...request, reason }).success).toBe(true);
    });

    it('selain QC, Lead, dan Super Admin ditolak; QC tetap tidak bisa membuat tiket RL', async () => {
        for (const role of ['OPERATOR', 'REVERSE_LOGISTIC', null]) {
            await expect(RlInstructionService.requestReQc(request, 'u', role)).rejects.toThrow(/Hanya QC/);
        }
        await expect(RlInstructionService.createInstructions({ instructions: [] }, 'u', 'QC_INSPECTOR')).rejects.toThrow(/Reverse Logistic/);
    });
});
