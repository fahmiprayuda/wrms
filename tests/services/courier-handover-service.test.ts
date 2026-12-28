import { describe, it, expect } from 'vitest';
import { koliBlockReason } from '@/services/courier-handover-service';

type Koli = Parameters<typeof koliBlockReason>[0];

const item = (rmaNumber: string, over: object = {}, ticket: object | null = {}) => ({
    packingStatus: 'HANDED_TO_OUTBOUND',
    outboundReconciliationStatus: 'MATCHED',
    outboundReleasedAt: null,
    merchantName: null,
    returnOrder: { rmaNumber, senderName: 'Siti' },
    dispositionActions: [{ actionType: 'RETURN_TO_MERCHANT' }],
    instructions: ticket ? [{ type: 'SEND_TO_MERCHANT', destinationName: 'Toko A', logisticsPartner: null, outboundAwb: null, ...ticket }] : [],
    ...over,
});
const koli = (...items: object[]) => ({ courierManifestId: null, weightKg: 1, items }) as unknown as Koli;
const HOLD = { outboundReconciliationStatus: 'HOLD_UNSCHEDULED' };

describe('koliBlockReason', () => {
    it('box siap bila semua RMA sudah Siap Kirim dengan tujuan yang sama', () => {
        expect(koliBlockReason(koli(item('R1'), item('R2', { outboundReconciliationStatus: 'RELEASED' })))).toBeNull();
    });

    it('satu RMA yang HOLD menahan seluruh box, dan hanya RMA itu yang disebut (Issue #119)', () => {
        expect(koliBlockReason(koli(item('R1'), item('R3', HOLD, null), item('R2', HOLD, null)))).toBe('Masih HOLD: R2, R3.');
    });

    it('menyebut RMA yang tiketnya dibatalkan setelah diterima Outbound', () => {
        expect(koliBlockReason(koli(item('R1'), item('R2', {}, null)))).toBe('Belum ada instruksi pengiriman aktif dari RL: R2.');
    });

    it('memeriksa lagi aturan isi box setelah semua RMA punya instruksi', () => {
        expect(koliBlockReason(koli(item('R1'), item('R2', {}, { destinationName: 'Toko B' })))).toMatch(/Toko A, Toko B/);
    });
});
