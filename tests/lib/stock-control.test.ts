import { describe, expect, it } from 'vitest';
import { picProblem } from '@/lib/pic';
import { executeInstructionSchema, handToPackerSchema, INSTRUCTION_TYPES, INSTRUCTION_TYPE_LABELS } from '@/lib/rl-instruction';
import { parseStayFilter, pickFromStorageNote, stayNote, stayQuery, stayStorage, type StayExit, type StayState } from '@/lib/stock-control';

const filter = (query: string) => parseStayFilter(new URLSearchParams(query));
const stay = (over: Partial<StayState> = {}): StayState => ({
    binCode: 'NOM-01-01-01', binType: 'NOT_MATCH', exitedAt: null, exitReason: null, exitDetail: null, ...over,
});
const left = (exitReason: StayExit | null, exitDetail: string | null = null) =>
    stayNote(stay({ exitedAt: new Date('2026-12-29T03:00:00Z'), exitReason, exitDetail }));

describe('filter rekap SC (Issue #121)', () => {
    it('default-nya Available tanpa batas tanggal', () => {
        expect(filter('')).toEqual({ view: 'AVAILABLE', q: '', from: '', to: '' });
        expect(filter('view=NGAWUR').view).toBe('AVAILABLE');
    });

    it('tanggal boleh diisi salah satu saja, tetapi tidak boleh terbalik atau salah format', () => {
        expect(filter('view=OUT&from=2026-12-01')).toMatchObject({ view: 'OUT', from: '2026-12-01', to: '' });
        expect(() => filter('from=2026-12-02&to=2026-12-01')).toThrow(/tidak boleh melewati/);
        expect(() => filter('from=01/12/2026')).toThrow(/YYYY-MM-DD/);
    });

    it('query URL menghasilkan filter yang sama lagi, jadi export sama dengan layar', () => {
        const original = filter('view=ALL&q= RMA1 &to=2026-12-29');
        expect(original.q).toBe('RMA1');
        expect(parseStayFilter(stayQuery(original))).toEqual(original);
    });
});

describe('Keterangan dan Storage', () => {
    it('barang yang masih di SC tertulis Available', () => {
        expect(stayNote(stay())).toBe('Available');
        expect(stayStorage(stay())).toBe('Notmatch · NOM-01-01-01');
        expect(stayStorage(stay({ binCode: null, binType: null }))).toBe('Belum putaway');
    });

    it('barang keluar menyebut alasan dan tujuannya', () => {
        expect(left('SEND_TO_MERCHANT', 'Erigo')).toBe('Kirim ke Merchant · Erigo');
        expect(left('RE_QC')).toBe('QC Ulang');
        expect(left('RELOCATION', 'KWH-01-01-01')).toBe('Pindah storage ke KWH-01-01-01');
        expect(left('LOST', 'BAC-9')).toBe('Hilang (BAC BAC-9)');
        expect(left(null)).toBe('Keluar');
        expect(stayStorage(stay({ binCode: null, binType: null, exitedAt: new Date() }))).toBe('-');
    });

    it('semua jenis tiket RL punya keterangan', () => {
        for (const type of INSTRUCTION_TYPES.filter((t) => t !== 'RELOCATION')) expect(left(type)).toBe(INSTRUCTION_TYPE_LABELS[type]);
    });
});

describe('keterangan ambil barang di QC → Packer (Issue #133)', () => {
    it('menyebut rak paket sebelumnya, atau belum putaway', () => {
        expect(pickFromStorageNote([{ binCode: 'BIN-CL-001' }])).toBe('Paket sebelumnya masih di BIN-CL-001. Ambil dulu sebelum diserahkan.');
        expect(pickFromStorageNote([{ binCode: null }])).toMatch(/belum putaway/);
    });

    it('tidak muncul untuk barang yang tidak ada di SC', () => {
        expect(pickFromStorageNote([])).toBeNull();
        expect(pickFromStorageNote()).toBeNull();
    });
});

describe('PIC', () => {
    it('hanya Operator atau Warehouse Lead yang aktif', () => {
        expect(picProblem({ isActive: true, role: 'OPERATOR' })).toBeNull();
        expect(picProblem({ isActive: true, role: 'WAREHOUSE_LEAD' })).toBeNull();
        expect(picProblem({ isActive: false, role: 'OPERATOR' })).toMatch(/aktif/);
        expect(picProblem({ isActive: true, role: 'QC_INSPECTOR' })).toMatch(/Operator/);
        expect(picProblem(null)).toMatch(/Operator/);
    });

    it('yang menyerahkan barang tidak boleh menjadi PIC In', () => {
        expect(picProblem({ isActive: true, role: 'WAREHOUSE_LEAD' }, true)).toMatch(/petugas lain/);
    });

    it('boleh tidak dikirim, artinya akun yang login', () => {
        expect(executeInstructionSchema.parse({ action: 'RELOCATE', binCode: 'A' }).picId).toBeUndefined();
        expect(handToPackerSchema.safeParse({ ticketIds: ['t1'], packerId: 'p1', picId: '' }).success).toBe(false);
    });
});
