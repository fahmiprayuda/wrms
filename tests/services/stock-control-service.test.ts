import { describe, expect, it } from 'vitest';
import { parseStayFilter } from '@/lib/stock-control';
import { buildRecapSheet, RECAP_COLUMNS, RECAP_SHEET_HEADERS } from '@/lib/stock-control-xlsx';
import { stayWhere, type RecapRow } from '@/services/stock-control-service';

const where = (query: string) => stayWhere(parseStayFilter(new URLSearchParams(query)));

describe('stayWhere (Issue #121)', () => {
    it('Available dan Out saling melengkapi, All memuat keduanya', () => {
        expect(where('')).toEqual({ exitedAt: null });
        expect(where('view=OUT')).toEqual({ exitedAt: { not: null } });
        expect(where('view=ALL')).toEqual({});
    });

    it('tanggal memakai hari WIB: tanggal keluar untuk Out, tanggal masuk untuk yang lain', () => {
        const day = { gte: new Date('2026-12-28T17:00:00Z'), lt: new Date('2026-12-29T17:00:00Z') };
        const query = 'from=2026-12-29&to=2026-12-29';
        expect(where(`view=OUT&${query}`)).toEqual({ exitedAt: day });
        expect(where(`view=ALL&${query}`)).toEqual({ enteredAt: day });
        expect(where(query)).toEqual({ exitedAt: null, enteredAt: day });
        expect(where('view=OUT&to=2026-12-29')).toEqual({ exitedAt: { lt: day.lt } });
    });

    it('mencari No RMA, Order ID, SKU, dan nama produk tanpa mengubah status yang dipilih', () => {
        const found = where('view=OUT&q=rma1');
        expect(found.exitedAt).toEqual({ not: null });
        const contains = { contains: 'rma1', mode: 'insensitive' };
        expect(found.returnItem).toEqual({
            OR: [{ sku: contains }, { productName: contains }, { returnOrder: { rmaNumber: contains } }, { returnOrder: { orderItemId: contains } }],
        });
    });
});

describe('export rekap SC', () => {
    const row: RecapRow = {
        id: 's1', rmaNumber: 'RMA1', orderItemId: null, sku: 'SKU1', productName: 'Kaos', quantity: 2, pcsPerQty: null, physicalPcs: null,
        storage: 'Notmatch · NOM-01-01-01', enteredAt: new Date('2026-12-29T03:00:00Z'), picIn: 'Budi', exitedAt: null, picOut: '', note: 'Available', origin: null, box: null,
    };
    const values = (r: RecapRow) => buildRecapSheet([r])[1].map((cell) => (cell as { value?: unknown } | null)?.value ?? null);

    it('kolomnya sama dengan judul dan jamnya WIB', () => {
        const [header, first] = buildRecapSheet([row]);
        expect([header.length, first.length, RECAP_COLUMNS.length]).toEqual([13, 13, 13]);
        expect(RECAP_SHEET_HEADERS.slice(-3)).toEqual(['Isi Box', 'RMA Satu Box', 'Asal Paket']);
        expect(values(row)).toEqual([
            'RMA1', '', 'Kaos', 2, 'Notmatch · NOM-01-01-01', new Date('2026-12-29T10:00:00Z'), 'Budi', null, '', 'Available', '', '', '',
        ]);
    });

    it('barang dari paket susulan menyebut asalnya (Issue #139)', () => {
        const at = RECAP_SHEET_HEADERS.indexOf('Asal Paket');
        expect(at).toBeGreaterThan(-1);
        expect(values({ ...row, origin: 'Follow-up #2 · Kelengkapan' })[at]).toBe('Follow-up #2 · Kelengkapan');
        expect(values(row)[at]).toBe('');
    });

    it('barang keluar memuat tanggal keluar dan PIC Out', () => {
        const out = values({ ...row, orderItemId: '123-456', exitedAt: new Date('2026-12-29T18:00:00Z'), picOut: 'Sari', note: 'QC Ulang' });
        expect([out[1], ...out.slice(7, 10)]).toEqual(['123-456', new Date('2026-12-30T01:00:00Z'), 'Sari', 'QC Ulang']);
    });

    it('RMA satu box memuat urutannya dan daftar RMA yang sama di setiap baris (Issue #125)', () => {
        const box = { id: 'b1', rmaNumbers: ['RMA1', 'RMA2'] };
        expect(values({ ...row, box }).slice(-3, -1)).toEqual(['1/2', 'RMA1, RMA2']);
        expect(values({ ...row, rmaNumber: 'RMA2', box }).slice(-3, -1)).toEqual(['2/2', 'RMA1, RMA2']);
    });
});
