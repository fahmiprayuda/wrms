import { describe, it, expect } from 'vitest';
import { summarizeByType, summarizeStorage } from '@/lib/storage';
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
