import { describe, it, expect } from 'vitest';
import { summarizeByType, summarizeStorage } from '@/lib/storage';
import { daysInWarehouse } from '@/services/inventory-service';

describe('summarizeByType', () => {
    it('menjumlah per tipe dan menghitung bin hampir penuh', () => {
        const [restock, scrap] = summarizeByType([
            { binType: 'SCRAP', capacity: 0, currentOccupancy: 0 },
            { binType: 'RESTOCK', capacity: 100, currentOccupancy: 85 },
            { binType: 'RESTOCK', capacity: 100, currentOccupancy: 15 },
        ]);
        expect(restock).toMatchObject({ binType: 'RESTOCK', binCount: 2, occupied: 100, capacity: 200, percent: 50, nearlyFull: 1 });
        expect(scrap).toMatchObject({ binType: 'SCRAP', percent: 0, nearlyFull: 0 });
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
            capacity: 10,
            currentOccupancy: 1,
        }));
        expect(summarizeStorage(bins).map((s) => s.binType)).toEqual(['NOT_MATCH', 'KEEP_WH', 'RESTOCK']);
    });
});
