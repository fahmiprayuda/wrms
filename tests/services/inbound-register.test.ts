// @vitest-environment node
import { describe, it, expect } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import { parseRegisterRange, toUtcBounds } from '@/services/inbound-register-service';
import { buildInboundRegisterSheet, INBOUND_REGISTER_HEADERS } from '@/lib/inbound-register-xlsx';

const row = {
    id: 's1',
    receivedAt: new Date('2026-12-23T18:30:00Z'),
    rmaNumber: 'RMA-001',
    trackingNumber: '001234567890123456',
    koli: 2,
    logistics: 'JNE',
    driverName: 'Budi',
    receiverName: 'Sari',
};

describe('Register Inbound', () => {
    it('memakai hari ini bila parameter kosong, dan menyamakan sisi yang kosong', () => {
        const now = new Date('2026-12-24T03:00:00Z');
        expect(parseRegisterRange(null, null, now)).toEqual({ from: '2026-12-24', to: '2026-12-24' });
        expect(parseRegisterRange('2026-12-01', null, now)).toEqual({ from: '2026-12-01', to: '2026-12-01' });
    });

    it('menolak tanggal tidak valid, rentang terbalik, dan rentang terlalu panjang', () => {
        expect(() => parseRegisterRange('2026-02-30', '2026-03-01')).toThrow('YYYY-MM-DD');
        expect(() => parseRegisterRange('2026-12-10', '2026-12-01')).toThrow('melewati');
        expect(() => parseRegisterRange('2025-01-01', '2026-12-01')).toThrow('maksimal');
    });

    it('mengubah rentang tanggal WIB menjadi batas UTC yang inklusif', () => {
        const { gte, lt } = toUtcBounds({ from: '2026-12-24', to: '2026-12-24' });
        expect(gte.toISOString()).toBe('2026-12-23T17:00:00.000Z');
        expect(lt.toISOString()).toBe('2026-12-24T17:00:00.000Z');
    });

    it('menyusun kolom sesuai Excel gudang, jam WIB, dan AWB sebagai teks', async () => {
        const sheet = buildInboundRegisterSheet([row]);
        expect(INBOUND_REGISTER_HEADERS).toEqual(['Tanggal', 'No RMA', 'No AWB', 'Koli', 'Logistik', 'Kurir', 'Penerima']);
        expect(sheet[1][0]).toMatchObject({ value: new Date('2026-12-24T01:30:00Z') });
        expect(sheet[1][2]).toEqual({ type: String, value: '001234567890123456' });

        const buffer = await writeXlsxFile(sheet).toBuffer();
        expect(buffer.subarray(0, 2).toString()).toBe('PK');
    });
});
