import { describe, it, expect } from 'vitest';
import { UNKNOWN_SENDER } from '@/constants/rma';
import { destinationText, originText, shipOutTarget, toKoliItem } from '@/lib/ship-out';
import { stayNote } from '@/lib/stock-control';
import type { KoliInstruction } from '@/lib/koli';

const ticket = (over: Partial<KoliInstruction> = {}): KoliInstruction => ({
    type: 'SEND_TO_MERCHANT',
    destinationName: 'Toko A',
    logisticsPartner: null,
    outboundAwb: null,
    ...over,
});
const item = (action: string | null, instructions: KoliInstruction[] = []) => ({
    merchantName: 'Erigo' as string | null,
    returnOrder: { rmaNumber: 'R1', senderName: 'Siti' },
    dispositionActions: action ? [{ actionType: action }] : [],
    instructions,
});

describe('Tujuan dan Asal di Packer (Issue #119)', () => {
    it.each([
        ['dari SC', item('STORED', [ticket({ type: 'SEND_TO_SERVICE_CENTER', destinationName: 'Anker SC' })]), 'Kirim ke Service Center · Anker SC', 'Dari SC'],
        ['dari QC, instruksi RL sudah ada', item('RETURN_TO_MERCHANT', [ticket()]), 'Kirim ke Merchant · Toko A', 'Dari QC'],
        ['dari QC, instruksi RL belum ada', item('RETURN_TO_MERCHANT'), 'Kirim ke Merchant', 'Dari QC'],
        ['dari QC ke customer', item('RETURN_TO_CUSTOMER'), 'Kirim ke Customer', 'Dari QC'],
        ['dari SC, tiketnya dibatalkan RL', item('STORED'), 'Belum ada instruksi', 'Dari SC'],
        ['instruksi RL berbeda dari keputusan QC', item('RETURN_TO_CUSTOMER', [ticket()]), 'Kirim ke Merchant · Toko A', 'Dari QC'],
        ['tiketnya bukan pengiriman', item('RETURN_TO_MERCHANT', [ticket({ type: 'RELOCATION', destinationName: null })]), 'Kirim ke Merchant', 'Dari QC'],
        ['belum pernah ada disposisi', item(null), 'Belum ada instruksi', 'Dari SC'],
    ])('%s', (_, value, destination, origin) => {
        expect([destinationText(value), originText(value)]).toEqual([destination, origin]);
    });
});

describe('Keterangan keluar di Rekap saat diserahkan ke Packer (Issue #133)', () => {
    it.each([
        ['tiket RL dari SC', item('STORED', [ticket({ type: 'SEND_TO_SERVICE_CENTER', destinationName: 'Anker SC' })]), 'Kirim ke Service Center · Anker SC'],
        ['tiket RL didahulukan dari keputusan QC', item('RETURN_TO_CUSTOMER', [ticket()]), 'Kirim ke Merchant · Toko A'],
        ['keputusan QC ke merchant', item('RETURN_TO_MERCHANT'), 'Kirim ke Merchant'],
        ['keputusan QC ke customer', item('RETURN_TO_CUSTOMER'), 'Kirim ke Customer'],
    ])('%s', (_, value, note) => {
        const target = shipOutTarget(value)!;
        const stay = { binCode: 'NOM-01-01-01', binType: 'NOT_MATCH', exitedAt: new Date(), exitReason: target.type, exitDetail: target.name };
        expect(stayNote(stay)).toBe(note);
    });

    it('tanpa tiket kirim dan tanpa keputusan kirim tidak punya tujuan', () => {
        expect(shipOutTarget(item('STORED'))).toBeNull();
        expect(shipOutTarget(item('STORED', [ticket({ type: 'RELOCATION', destinationName: null })]))).toBeNull();
    });
});

describe('toKoliItem', () => {
    it('memakai nama merchant atau customer sesuai keputusan QC', () => {
        expect(toKoliItem(item('RETURN_TO_MERCHANT'))).toMatchObject({ rmaNumber: 'R1', instruction: null, qcDecision: 'SEND_TO_MERCHANT', partyName: 'Erigo' });
        expect(toKoliItem(item('RETURN_TO_CUSTOMER'))).toMatchObject({ qcDecision: 'SEND_TO_CUSTOMER', partyName: 'Siti' });
    });

    it('nama pengganti untuk RMA di luar Master Data tidak dianggap nama customer', () => {
        const unknown = { ...item('RETURN_TO_CUSTOMER'), returnOrder: { rmaNumber: 'R1', senderName: UNKNOWN_SENDER } };
        expect(toKoliItem(unknown).partyName).toBeNull();
    });
});
