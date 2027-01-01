import { describe, expect, it } from 'vitest';
import {
    matchesHandoverFilter,
    matchScan,
    parseHandoverDraft,
    readWeightField,
    toKg,
    weightProblem,
} from '@/lib/sc-handover';

const entries = [
    { rmaNumber: 'RMA1001', awbs: ['JX1234567890'] },
    { rmaNumber: 'RMA1002', awbs: ['00998877', 'SHARED1'] },
    { rmaNumber: 'RMA1003', awbs: ['SHARED1'] },
];
const codes = entries.flatMap((e) => [e.rmaNumber, ...e.awbs]);

describe('matchScan', () => {
    it('mengenali RMA dan AWB tanpa membedakan huruf besar', () => {
        expect(matchScan(entries, 'rma1001')).toEqual({ entry: entries[0] });
        expect(matchScan(entries, '00998877')).toEqual({ entry: entries[1] });
    });

    it('tidak memilih salah satu RMA bila AWB-nya dipakai bersama', () => {
        expect(matchScan(entries, 'SHARED1')).toMatchObject({ problem: 'SHARED_AWB', message: expect.stringContaining('RMA1002, RMA1003') });
        expect(matchScan(entries, 'RMA9')).toMatchObject({ problem: 'NOT_FOUND' });
    });

    it('dua barang dari RMA yang sama: No RMA meminta pilihan, AWB paketnya langsung menunjuk (Issue #139)', () => {
        const two = [...entries, { rmaNumber: 'RMA1001', awbs: ['JNE-2'] }];
        expect(matchScan(two, 'RMA1001')).toEqual({ choices: [two[0], two[3]] });
        expect(matchScan(two, 'JNE-2')).toEqual({ entry: two[3] });
    });
});

describe('weightProblem dan toKg', () => {
    it('berat boleh kosong dan boleh memakai koma', () => {
        for (const ok of ['', '  ', '1', '1.25', '1,25', '.5', '1000']) expect(weightProblem(ok)).toBeNull();
        expect(toKg('')).toBeNull();
        expect(toKg('1,2346')).toBe(1.235);
    });

    it('menolak nol, di atas batas, dan yang bukan angka', () => {
        for (const bad of ['0', '0,0001', '-1', '1000.1', '1234567890', '1.2.3', '1e2', 'RMA9999']) expect(weightProblem(bad)).not.toBeNull();
    });
});

describe('readWeightField', () => {
    it('mengenali kode yang ter-scan ke kolom berat', () => {
        expect(readWeightField('RMA1001', codes)).toEqual({ weight: '', scanned: 'RMA1001' });
        expect(readWeightField('jx1234567890', codes)).toEqual({ weight: '', scanned: 'JX1234567890' });
    });

    it('mempertahankan berat yang sudah diketik sebelum scan', () => {
        expect(readWeightField('1,25RMA1002', codes)).toEqual({ weight: '1,25', scanned: 'RMA1002' });
        expect(readWeightField('1.2500998877', codes)).toEqual({ weight: '1.25', scanned: '00998877' });
        expect(readWeightField('XXRMA1002', codes)).toEqual({ weight: '', scanned: 'RMA1002' });
    });

    it('berat biasa dan kode asing dikembalikan apa adanya', () => {
        expect(readWeightField(' 2.5 ', codes)).toEqual({ weight: '2.5', scanned: null });
        expect(readWeightField('RMA9999', codes)).toEqual({ weight: 'RMA9999', scanned: null });
    });
});

describe('parseHandoverDraft (Issue #99)', () => {
    it('mempertahankan berat RMA yang centangnya dilepas dan membuang RMA yang sudah tidak siap', () => {
        const raw = JSON.stringify({ picked: ['a', 'x'], weights: { a: '1', b: '2,5', x: '3' }, notes: 'pagi' });
        expect(parseHandoverDraft(raw, ['a', 'b'])).toEqual({ picked: ['a'], weights: { a: '1', b: '2,5' }, boxes: {}, notes: 'pagi' });
    });

    it('tetap membaca draft format lama', () => {
        const raw = JSON.stringify({ picks: { a: '1,2', b: '' }, notes: '' });
        expect(parseHandoverDraft(raw, ['a', 'b'])).toEqual({ picked: ['a', 'b'], weights: { a: '1,2', b: '' }, boxes: {}, notes: '' });
    });

    it('mempertahankan pilihan box (Issue #123)', () => {
        const raw = JSON.stringify({ picked: ['a'], weights: {}, boxes: { a: 'solo:a', b: 1, x: 'k' }, notes: '' });
        expect(parseHandoverDraft(raw, ['a', 'b']).boxes).toEqual({ a: 'solo:a' });
    });

    it('mulai dari kosong bila draft tidak ada atau rusak', () => {
        for (const raw of [null, '{', '[]', '"x"', '{"picked":1,"weights":[1]}']) {
            expect(parseHandoverDraft(raw, ['a'])).toEqual({ picked: [], weights: {}, boxes: {}, notes: '' });
        }
    });
});

describe('matchesHandoverFilter', () => {
    it('Belum ditimbang hanya berisi yang dicentang tanpa berat', () => {
        expect(matchesHandoverFilter('UNWEIGHED', true, ' ')).toBe(true);
        expect(matchesHandoverFilter('UNWEIGHED', true, '1')).toBe(false);
        expect(matchesHandoverFilter('UNWEIGHED', false, '')).toBe(false);
        expect(matchesHandoverFilter('UNPICKED', false, '1')).toBe(true);
        expect(matchesHandoverFilter('UNPICKED', true, '')).toBe(false);
        expect(matchesHandoverFilter('ALL', false, '')).toBe(true);
    });
});
