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
        expect(rows.map((r) => [r.rmaNumber, r.awb, r.koliCode])).toEqual([
            ['RMA1', 'AWB1', 'PKG-1'],
            ['RMA2', 'AWB2', 'PKG-1'],
        ]);
    });

    it('berat hanya di baris pertama tiap koli', () => {
        expect(rows.map((r) => r.weightKg)).toEqual([2.5, null]);
    });

    it('sheet Excel memakai jam WIB dan mengosongkan sel berat baris lanjutan', () => {
        const [header, first, second] = buildOutboundRegisterSheet(rows);
        expect(header).toHaveLength(OUTBOUND_REGISTER_HEADERS.length);
        expect((first[0] as { value: Date }).value.toISOString()).toBe('2026-12-24T10:00:00.000Z');
        expect(second[4]).toBeNull();
    });
});
