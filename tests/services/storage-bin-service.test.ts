import { describe, it, expect } from 'vitest';
import { createStorageBinSchema } from '@/services/storage-bin-service';
import { generateStorageBinCode, BIN_TYPE_PREFIXES } from '@/constants/rma';

describe('Storage Bin Service Module Unit Tests', () => {
    describe('createStorageBinSchema (Zod Validation)', () => {
        const validPayload = {
            binType: 'NOT_MATCH',
            zone: 1,
            rack: 2,
            level: 3,
            label: 'Rak Notmatch Zona 1',
            capacity: 50,
        };

        it('harus lolos validasi untuk payload lengkap', () => {
            const res = createStorageBinSchema.safeParse(validPayload);
            expect(res.success).toBe(true);
        });

        it('harus menolak zona/rak/level nol atau negatif', () => {
            expect(createStorageBinSchema.safeParse({ ...validPayload, zone: 0 }).success).toBe(false);
            expect(createStorageBinSchema.safeParse({ ...validPayload, rack: -1 }).success).toBe(false);
            expect(createStorageBinSchema.safeParse({ ...validPayload, level: 0 }).success).toBe(false);
        });

        it('harus menolak kapasitas nol atau negatif', () => {
            expect(createStorageBinSchema.safeParse({ ...validPayload, capacity: 0 }).success).toBe(false);
        });

        it('harus menolak label kosong atau terlalu pendek', () => {
            expect(createStorageBinSchema.safeParse({ ...validPayload, label: 'A' }).success).toBe(false);
        });

        it('harus menolak binType kosong', () => {
            expect(createStorageBinSchema.safeParse({ ...validPayload, binType: '' }).success).toBe(false);
        });
    });

    describe('generateStorageBinCode() (ADR-017)', () => {
        it('harus generate kode sesuai format {PREFIX}-{zona}-{rak}-{level}, 2 digit zero-padded', () => {
            expect(generateStorageBinCode('NOT_MATCH', 1, 2, 3)).toBe('NOM-01-02-03');
            expect(generateStorageBinCode('KEEP_LOG', 1, 1, 2)).toBe('LOG-01-01-02');
            expect(generateStorageBinCode('KEEP_WH', 2, 3, 4)).toBe('WH-02-03-04');
            expect(generateStorageBinCode('KEEP_PO', 5, 6, 7)).toBe('PO-05-06-07');
        });

        it('tidak memotong angka 2 digit (hanya nambah leading zero kalau kurang dari 2 digit)', () => {
            expect(generateStorageBinCode('NOT_MATCH', 12, 1, 1)).toBe('NOM-12-01-01');
        });

        it('angka 3 digit tetap tampil utuh (padStart tidak memotong)', () => {
            expect(generateStorageBinCode('NOT_MATCH', 123, 1, 1)).toBe('NOM-123-01-01');
        });

        it('binType yang tidak dikenal pakai prefix fallback XX', () => {
            expect(generateStorageBinCode('UNKNOWN_TYPE', 1, 1, 1)).toBe('XX-01-01-01');
        });
    });

    describe('BIN_TYPE_PREFIXES — 4 kategori storage baru (ADR-016)', () => {
        it('harus punya prefix yang benar sesuai konfirmasi user', () => {
            expect(BIN_TYPE_PREFIXES.NOT_MATCH).toBe('NOM');
            expect(BIN_TYPE_PREFIXES.KEEP_LOG).toBe('LOG');
            expect(BIN_TYPE_PREFIXES.KEEP_WH).toBe('WH');
            expect(BIN_TYPE_PREFIXES.KEEP_PO).toBe('PO');
        });
    });
});
