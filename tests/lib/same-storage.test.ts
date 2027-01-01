import { describe, expect, it } from 'vitest';
import { sameStorageClaim, sameStorageProblem, storageClaims } from '@/lib/same-storage';

type Item = Parameters<typeof storageClaims>[0];
const item = (over: Partial<Item> = {}): Item => ({
    id: 'i1', arrivalId: null, mergedIntoId: null, packingStatus: 'NOT_APPLICABLE', outboundReleasedAt: null, currentGrade: 'GRADE_A',
    currentBin: { code: 'LOG-01-01-01', binType: 'KEEP_LOG' }, plannedBinType: 'KEEP_LOG', atReQc: false, lost: false, relocation: null,
    position: 'LOG-01-01-01', ...over,
});
const places = (over: Partial<Item> = {}) => storageClaims(item(over)).map((c) => [c.binType, c.binCode]);
const waiting = { currentBin: null, position: 'Menunggu Putaway' };

describe('storageClaims (Issue #139)', () => {
    it('barang di rak memakai storage raknya, bukan storage yang dulu dipilih QC', () => {
        expect(places({ plannedBinType: 'NOT_MATCH' })).toEqual([['KEEP_LOG', 'LOG-01-01-01']]);
    });

    it('barang yang belum di rak memakai storage pilihan QC', () => {
        expect(places(waiting)).toEqual([['KEEP_LOG', null]]);
        expect(places({ ...waiting, currentBin: { code: 'BIN-IB-001', binType: 'INBOUND_STAGING' } })).toEqual([['KEEP_LOG', null]]);
        expect(places({ ...waiting, currentGrade: null })).toEqual([]);
    });

    it('tujuan Relokasi ikut dihitung sebelum barangnya dipindah', () => {
        expect(places({ relocation: { binType: 'BKP', ticketNumber: 'TKT-1' } })).toEqual([['KEEP_LOG', 'LOG-01-01-01'], ['BKP', null]]);
    });

    it('barang yang tidak lagi memakai storage tidak dihitung', () => {
        const gone: Partial<Item>[] = [
            { mergedIntoId: 'i2' }, { outboundReleasedAt: new Date() }, { lost: true }, { atReQc: true }, { packingStatus: 'PENDING_PACKING' },
        ];
        for (const over of gone) expect(places(over)).toEqual([]);
    });
});

describe('dua stok RMA yang sama di jenis storage yang sama', () => {
    const onRack = storageClaims(item())[0];
    const inQueue = storageClaims(item({ id: 'i3', arrivalId: 's3', ...waiting }))[0];
    const self = { itemIds: [undefined], arrivalId: 's2' };

    it('bentrok menurut jenis storage, walaupun raknya berbeda', () => {
        expect(sameStorageClaim([onRack], 'KEEP_LOG', self)).toBe(onRack);
        expect(sameStorageClaim([onRack], 'KEEP_WH', self)).toBeNull();
        expect(sameStorageClaim([onRack], null, self)).toBeNull();
    });

    it('yang sudah di rak didahulukan, karena itu yang bisa diminta QC Ulang', () => {
        expect(sameStorageClaim([inQueue, onRack], 'KEEP_LOG', self)).toBe(onRack);
    });

    it('barangnya sendiri, yang sedang disatukan, dan yang datang bersamanya tidak dihitung', () => {
        expect(sameStorageClaim([onRack], 'KEEP_LOG', { itemIds: ['i1'], arrivalId: null })).toBeNull();
        expect(sameStorageClaim([inQueue], 'KEEP_LOG', { itemIds: ['i1', 'i3'], arrivalId: null })).toBeNull();
        expect(sameStorageClaim([onRack], 'KEEP_LOG', { itemIds: ['i9'], arrivalId: null })).toBeNull();
    });

    it('pesannya menyebut rak, atau posisi barang yang masih ditunggu', () => {
        expect(sameStorageProblem('RMA1', onRack)).toBe('RMA1 sudah ada di Keep Log (rak LOG-01-01-01). Minta QC Ulang supaya disatukan.');
        expect(sameStorageProblem('RMA1', inQueue)).toMatch(/juga akan disimpan di Keep Log, posisinya sekarang: Menunggu Putaway\. Tunggu sampai di rak/);
        const moving = storageClaims(item({ relocation: { binType: 'BKP', ticketNumber: 'TKT-1' } }))[1];
        expect(sameStorageProblem('RMA1', moving)).toMatch(/akan dipindah ke .*\(TKT-1\)/);
    });
});
