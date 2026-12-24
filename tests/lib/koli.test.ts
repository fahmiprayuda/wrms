import { describe, it, expect } from 'vitest';
import { koliMixReason, resolveAwbs, type KoliInstruction, type KoliItem } from '@/lib/koli';

const item = (rmaNumber: string, instruction: Partial<KoliInstruction> | null = {}): KoliItem => ({
    rmaNumber,
    instruction: instruction && {
        type: 'SEND_TO_MERCHANT',
        destinationName: 'Toko A',
        logisticsPartner: null,
        outboundAwb: null,
        ...instruction,
    },
});

describe('koliMixReason', () => {
    it('membolehkan beberapa RMA dengan instruksi yang sama, tanpa peduli kapitalisasi', () => {
        expect(koliMixReason([item('R1'), item('R2', { destinationName: ' toko a ' })])).toBeNull();
    });

    it('menolak tujuan atau jenis yang berbeda', () => {
        expect(koliMixReason([item('R1'), item('R2', { destinationName: 'Toko B' })])).toMatch(/tujuan/);
        expect(koliMixReason([item('R1'), item('R2', { type: 'SEND_TO_CUSTOMER' })])).toMatch(/tujuan/);
    });

    it('menolak logistik berbeda, tetapi logistik yang masih kosong boleh', () => {
        const jne = item('R1', { logisticsPartner: 'JNE' });
        expect(koliMixReason([jne, item('R2', { logisticsPartner: 'SiCepat' })])).toMatch(/Logistik/);
        expect(koliMixReason([jne, item('R2')])).toBeNull();
    });

    it('barang tanpa instruksi hanya boleh satu koli dengan RMA yang sama', () => {
        expect(koliMixReason([item('R1', null), item('R1', null)])).toBeNull();
        expect(koliMixReason([item('R1', null), item('R2', null)])).toMatch(/tanpa instruksi/);
        expect(koliMixReason([item('R1'), item('R2', null)])).toMatch(/tanpa instruksi/);
    });
});

describe('resolveAwbs', () => {
    it('memakai AWB dari RL, atau isian Outbound bila RL belum mengisi', () => {
        const awbs = resolveAwbs([item('R1', { outboundAwb: 'AWB1' }), item('R2')], { R2: ' AWB2 ' });
        expect(Object.fromEntries(awbs)).toEqual({ R1: 'AWB1', R2: 'AWB2' });
    });

    it('menolak isian yang berbeda dari AWB RL', () => {
        expect(() => resolveAwbs([item('R1', { outboundAwb: 'AWB1' })], { R1: 'LAIN' })).toThrow(/tidak sama/);
    });

    it('mewajibkan AWB kecuali Tukar Guling dan IR', () => {
        expect(() => resolveAwbs([item('R1')], {})).toThrow(/wajib/);
        const optional = [item('R1', { type: 'EXCHANGE_SUPPLIER' }), item('R2', { type: 'SEND_TO_WAREHOUSE_IR' })];
        expect([...resolveAwbs(optional, {}).values()]).toEqual([null, null]);
    });

    it('menolak satu AWB untuk dua RMA', () => {
        expect(() => resolveAwbs([item('R1'), item('R2')], { R1: 'X', R2: 'x' })).toThrow(/satu RMA/);
    });
});
