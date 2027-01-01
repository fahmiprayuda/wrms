// @vitest-environment node
import { describe, it, expect } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import { countedRows, parseInboundRegisterFilter, parseRegisterRange, toUtcBounds } from '@/services/inbound-register-service';
import { buildInboundRegisterSheet, INBOUND_REGISTER_HEADERS } from '@/lib/inbound-register-xlsx';

const row = {
    id: 's1',
    receivedAt: new Date('2026-12-23T18:30:00Z'),
    rmaNumber: 'RMA-001',
    trackingNumber: '001234567890123456',
    koli: 2,
    boxIndex: 1,
    boxRmaCount: 3,
    logistics: 'JNE',
    driverName: 'Budi',
    receiverName: 'Sari',
    status: 'HANDED_OVER_TO_QC' as const,
    qcHandoverAt: new Date('2026-12-23T19:00:00Z'),
    qcReceivedAt: null,
    note: null,
    voided: false,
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

    it('membaca filter status dan paket pending, serta menolak status yang tidak dikenal', () => {
        const parse = (q: string) => parseInboundRegisterFilter(new URLSearchParams(q), new Date('2026-12-24T03:00:00Z'));
        const range = { from: '2026-12-24', to: '2026-12-24' };
        expect(parse('')).toEqual({ view: 'RANGE', range, status: null });
        expect(parse('status=')).toEqual({ view: 'RANGE', range, status: null });
        expect(parse('status=AT_INBOUND')).toEqual({ view: 'RANGE', range, status: 'AT_INBOUND' });
        expect(parse('pending=1&from=2020-01-01')).toEqual({ view: 'PENDING' });
        expect(() => parse('status=HILANG')).toThrow('Status tidak dikenal');
    });

    it('mencari RMA atau AWB di semua tanggal, apa pun filter lainnya', () => {
        const parse = (q: string) => parseInboundRegisterFilter(new URLSearchParams(q));
        expect(parse('q=%20RMA1%20')).toEqual({ view: 'SEARCH', query: 'RMA1' });
        expect(parse('q=RMA1&pending=1&from=2026-12-01&status=AT_INBOUND')).toEqual({ view: 'SEARCH', query: 'RMA1' });
        expect(parse('q=%20').view).toBe('RANGE');
        expect(() => parse('q=12')).toThrow('minimal 3 karakter');
        expect(() => parse(`q=${'1'.repeat(101)}`)).toThrow('maksimal 100');
    });

    it('mengubah rentang tanggal WIB menjadi batas UTC yang inklusif', () => {
        const { gte, lt } = toUtcBounds({ from: '2026-12-24', to: '2026-12-24' });
        expect(gte.toISOString()).toBe('2026-12-23T17:00:00.000Z');
        expect(lt.toISOString()).toBe('2026-12-24T17:00:00.000Z');
    });

    it('menyusun kolom sesuai Excel gudang, jam WIB, dan AWB sebagai teks', async () => {
        const sheet = buildInboundRegisterSheet([row]);
        expect(INBOUND_REGISTER_HEADERS).toEqual([
            'Tanggal', 'No RMA', 'No AWB', 'Koli', 'Logistik', 'Kurir', 'Penerima', 'Status', 'Waktu HO ke QC', 'Waktu Diterima QC', 'RMA dalam Koli', 'Keterangan',
        ]);
        expect(sheet[1]).toHaveLength(INBOUND_REGISTER_HEADERS.length);
        expect(sheet[1].slice(7)).toMatchObject([
            { value: 'Handed Over to QC' },
            { value: new Date('2026-12-24T02:00:00Z') },
            { value: '-' },
            { type: String, value: '1/3' },
            { type: String, value: '' },
        ]);
        const voided = { ...row, voided: true, note: 'Salah input' };
        expect(buildInboundRegisterSheet([voided])[1][3]).toEqual({ type: String, value: '-' });
        expect(countedRows([row, voided])).toEqual([row]);
        expect(sheet[1][0]).toMatchObject({ value: new Date('2026-12-24T01:30:00Z') });
        expect(sheet[1][2]).toEqual({ type: String, value: '001234567890123456' });

        const buffer = await writeXlsxFile(sheet).toBuffer();
        expect(buffer.subarray(0, 2).toString()).toBe('PK');
    });
});
