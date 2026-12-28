import { describe, it, expect } from 'vitest';
import { buildRegisterRows } from '@/services/outbound-register-service';
import { buildOutboundRegisterSheet, OUTBOUND_REGISTER_HEADERS } from '@/lib/outbound-register-xlsx';

const manifest = {
    createdAt: new Date('2026-12-24T03:00:00Z'),
    logisticsPartner: 'JNE',
    courierName: 'Budi',
    senderName: 'Sari',
};

describe('Register Outbound', () => {
    const rows = buildRegisterRows([
        {
            code: 'PKG-1',
            weightKg: 2.5,
            manifest,
            items: [
                { rmaNumber: 'RMA2', outboundAwb: 'AWB2' },
                { rmaNumber: 'RMA1', outboundAwb: 'AWB1' },
                { rmaNumber: 'RMA1', outboundAwb: 'AWB1' },
            ],
        },
    ]);

    it('satu baris per RMA per koli', () => {
        expect(rows.map((r) => [r.rmaNumber, r.awb, r.boxOrder])).toEqual([
            ['RMA1', 'AWB1', '1/2'],
            ['RMA2', 'AWB2', '2/2'],
        ]);
    });

    it('jumlah koli tetap dihitung per box, dan baris satu box berurutan', () => {
        const box = (code: string, ...rmas: string[]) => ({ code, weightKg: 1, manifest, items: rmas.map((rmaNumber) => ({ rmaNumber, outboundAwb: null })) });
        const list = buildRegisterRows([box('PKG-A', 'RMA5', 'RMA2'), box('PKG-B', 'RMA3'), box('PKG-C', 'RMA1')]);
        expect(list.map((r) => `${r.rmaNumber} ${r.boxOrder}`)).toEqual(['RMA1 1/1', 'RMA2 1/2', 'RMA5 2/2', 'RMA3 1/1']);
        expect(new Set(list.map((r) => r.koliCode)).size).toBe(3);
        expect(list.reduce((sum, r) => sum + (r.weightKg ?? 0), 0)).toBe(3);
    });

    it('berat hanya di baris pertama tiap koli', () => {
        expect(rows.map((r) => r.weightKg)).toEqual([2.5, null]);
    });

    it('sheet Excel memakai jam WIB dan mengosongkan sel berat baris lanjutan', () => {
        const [header, first, second] = buildOutboundRegisterSheet(rows);
        expect(header).toHaveLength(OUTBOUND_REGISTER_HEADERS.length);
        expect((first[0] as { value: Date }).value.toISOString()).toBe('2026-12-24T10:00:00.000Z');
        expect(second[4]).toBeNull();
        expect([first, second].map((r) => (r[3] as { value: string }).value)).toEqual(['1/2', '2/2']);
        expect(JSON.stringify([first, second])).not.toContain('PKG-');
    });
});
