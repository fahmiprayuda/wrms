import { describe, it, expect } from 'vitest';
import { BIN_TYPE_LABELS, binProblem, selectBins, summarizeByType, summarizeStorage } from '@/lib/storage';
import { daysInWarehouse } from '@/services/inventory-service';

describe('summarizeByType', () => {
    it('menjumlah bin dan isinya per tipe', () => {
        const [restock, scrap] = summarizeByType([
            { binType: 'SCRAP', currentOccupancy: 0 },
            { binType: 'RESTOCK', currentOccupancy: 85 },
            { binType: 'RESTOCK', currentOccupancy: 15 },
        ]);
        expect(restock).toMatchObject({ binType: 'RESTOCK', binCount: 2, occupied: 100 });
        expect(scrap).toMatchObject({ binType: 'SCRAP', binCount: 1, occupied: 0 });
    });
});

describe('daysInWarehouse', () => {
    it('menghitung selisih hari kalender WIB', () => {
        // 23:00 WIB dan 01:00 WIB keesokan harinya.
        expect(daysInWarehouse(new Date('2026-12-23T16:00:00Z'), new Date('2026-12-23T18:00:00Z'))).toBe(1);
        expect(daysInWarehouse(new Date('2026-12-23T18:00:00Z'), new Date('2026-12-23T19:00:00Z'))).toBe(0);
    });
});

describe('summarizeStorage', () => {
    it('membuang area transit dan mendahulukan kategori hasil QC', () => {
        const bins = ['INBOUND_STAGING', 'QC_AREA', 'OUTBOUND_STAGING', 'RESTOCK', 'KEEP_WH', 'NOT_MATCH'].map((binType) => ({
            binType,
           
            currentOccupancy: 1,
        }));
        expect(summarizeStorage(bins).map((s) => s.binType)).toEqual(['NOT_MATCH', 'KEEP_WH', 'RESTOCK']);
    });
});

describe('binProblem', () => {
    it('hanya area staging yang bukan tempat menyimpan', () => {
        const rejected = Object.keys(BIN_TYPE_LABELS).filter((binType) => binProblem({ code: 'X', binType }));
        expect(rejected).toEqual(['INBOUND_STAGING', 'QC_AREA', 'OUTBOUND_STAGING']);
    });
});

describe('selectBins (Issue #143)', () => {
    const bin = (code: string, binType: string, currentOccupancy = 0) => ({ code, binType, currentOccupancy });
    // Urutan dari database: menurut tipe, lalu kode.
    const bins = [
        bin('BIN-IB-001', 'INBOUND_STAGING'),
        bin('BIN-RS-001', 'RESTOCK', 2),
        bin('BIN-OS-001', 'OUTBOUND_STAGING', 4),
        bin('NOM-01-01-01', 'NOT_MATCH'),
        bin('LOG-01-01-01', 'KEEP_LOG', 6),
        bin('LOG-01-01-02', 'KEEP_LOG'),
    ];
    const select = (over: Partial<Parameters<typeof selectBins>[1]> = {}) => selectBins(bins, { q: '', type: '', bin: null, ...over });
    const codes = (over?: Parameters<typeof select>[0]) => select(over).listed.map((b) => b.code);

    it('menampilkan semua storage, tipe yang terisi lebih dulu', () => {
        const { types, active, listed, opened } = select();
        expect(types.map((t) => t.binType)).toEqual(['KEEP_LOG', 'RESTOCK', 'NOT_MATCH']);
        expect(listed.map((b) => b.code)).toEqual(['LOG-01-01-01', 'LOG-01-01-02', 'BIN-RS-001', 'NOM-01-01-01']);
        expect([active, opened]).toEqual([null, null]);
    });

    it('memfilter satu tipe, dan mengabaikan tipe yang tidak dikenal', () => {
        expect(codes({ type: 'KEEP_LOG' })).toEqual(['LOG-01-01-01', 'LOG-01-01-02']);
        expect(codes({ type: 'ENTAH' })).toEqual(codes());
    });

    it('mencari di semua tipe, tanpa terikat filternya', () => {
        expect(codes({ q: '01-01-01', type: 'KEEP_LOG' })).toEqual(['LOG-01-01-01', 'NOM-01-01-01']);
        expect(codes({ q: 'xyz' })).toEqual([]);
    });

    it('area staging tidak pernah ikut, walaupun tipe atau kodenya diminta', () => {
        expect(codes({ type: 'OUTBOUND_STAGING' })).toEqual(codes());
        expect(codes({ q: '001' })).toEqual(['BIN-RS-001']);
        expect(select({ q: 'BIN-OS-001' })).toMatchObject({ listed: [], opened: null });
        expect(select({ bin: 'BIN-OS-001' }).opened).toBeNull();
    });

    it('membuka bin yang dipilih selama bin itu ada di daftar', () => {
        expect(select({ bin: 'LOG-01-01-01' }).opened?.code).toBe('LOG-01-01-01');
        expect(select({ type: 'KEEP_LOG', bin: 'NOM-01-01-01' }).opened).toBeNull();
    });

    it('langsung membuka hasil pencarian yang pasti, kecuali sengaja ditutup', () => {
        expect(select({ q: 'log-01-01-01' }).opened?.code).toBe('LOG-01-01-01');
        expect(select({ q: 'nom' }).opened?.code).toBe('NOM-01-01-01');
        expect(select({ q: 'log' }).opened).toBeNull();
        expect(select({ q: 'nom', bin: '' }).opened).toBeNull();
    });
});
