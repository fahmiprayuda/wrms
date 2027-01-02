import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
    canHandleInstruction,
    canManageInstruction,
    evaluateOutboundRelease,
    ineligibleReason,
    instructionInputSchema,
    isTicketReady,
    needsInstruction,
    nextExecutionStep,
    pickupDateProblem,
    releasesHold,
    relocationProblem,
    reQcHandoverSchema,
    reQcIneligibleReason,
    sharedAwbProblem,
    SHIPPING_TYPES,
} from '@/lib/rl-instruction';
import { detectRepeatShipmentContext } from '@/services/handover-service';
import { IMPORT_HEADERS, matchImportRow, parseImportRows } from '@/lib/rl-instruction-xlsx';

const base = { returnItemId: 'i1', destinationName: 'Toko A', scheduledDate: '2026-12-30' };
const eligible = { handoverComplete: true, orderCancelled: false, released: false, underInvestigation: false, hasActiveTicket: false };

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-28T03:00:00Z') });
});
afterEach(() => {
    vi.useRealTimers();
});

describe('Tanggal pickup (Issue #109)', () => {
    it('menolak kemarin dan menerima hari ini menurut WIB', () => {
        // 28 Des 01:00 WIB, masih 27 Des di UTC.
        const now = new Date('2026-12-27T18:00:00Z');
        expect(pickupDateProblem('2026-12-27', null, now)).toContain('sudah lewat');
        expect(pickupDateProblem('2026-12-28', null, now)).toBeNull();
    });

    it('tanggal lama tiket boleh dipakai lagi, tanggal lampau lain tidak', () => {
        const current = new Date('2026-12-20');
        expect(pickupDateProblem('2026-12-20', current)).toBeNull();
        expect(pickupDateProblem('2026-12-21', current)).toContain('sudah lewat');
    });

    it('berlaku untuk pengiriman saja', () => {
        const past = { ...base, scheduledDate: '2026-12-27' };
        const sent = instructionInputSchema.safeParse({ ...past, type: 'SEND_TO_MERCHANT' });
        expect(sent.error?.issues.map((i) => i.message)).toEqual([expect.stringContaining('sudah lewat')]);
        expect(instructionInputSchema.safeParse({ ...past, type: 'RE_QC', reason: 'cek ulang' }).success).toBe(true);
    });
});

describe('Tiket instruksi RL', () => {
    it('hanya RL dan Super Admin yang boleh membuat, SC yang menangani', () => {
        expect(canManageInstruction('REVERSE_LOGISTIC')).toBe(true);
        expect(canManageInstruction('SUPER_ADMIN')).toBe(true);
        expect(canManageInstruction('OPERATOR')).toBe(false);
        expect(canHandleInstruction('OPERATOR')).toBe(true);
        expect(canHandleInstruction('REVERSE_LOGISTIC')).toBe(false);
    });

    it('pengiriman (termasuk IR) wajib tujuan dan tanggal pickup', () => {
        expect(instructionInputSchema.safeParse({ ...base, type: 'SEND_TO_WAREHOUSE_IR' }).success).toBe(true);
        expect(instructionInputSchema.safeParse({ returnItemId: 'i1', type: 'SEND_TO_WAREHOUSE_IR' }).success).toBe(false);
    });

    it('QC ulang wajib alasan, relokasi wajib alasan dan bin tujuan', () => {
        expect(instructionInputSchema.safeParse({ returnItemId: 'i1', type: 'RE_QC', reason: 'cek ulang' }).success).toBe(true);
        expect(instructionInputSchema.safeParse({ returnItemId: 'i1', type: 'RE_QC' }).success).toBe(false);
        expect(instructionInputSchema.safeParse({ returnItemId: 'i1', type: 'RELOCATION', reason: 'rapikan' }).success).toBe(false);
    });

    it('menolak barang yang sudah keluar, diinvestigasi, atau sudah punya tiket', () => {
        expect(ineligibleReason(eligible)).toBeNull();
        expect(ineligibleReason({ ...eligible, released: true })).toContain('keluar');
        expect(ineligibleReason({ ...eligible, underInvestigation: true })).toContain('investigasi');
        expect(ineligibleReason({ ...eligible, hasActiveTicket: true })).toContain('tiket');
    });

    it('outbound: tanpa instruksi HOLD, semua jenis pengiriman boleh lepas', () => {
        expect(evaluateOutboundRelease(null).outcome).toBe('HOLD_UNSCHEDULED');
        expect(evaluateOutboundRelease('RE_QC').outcome).toBe('HOLD_MISMATCH');
        for (const type of ['SEND_TO_SERVICE_CENTER', 'EXCHANGE_SUPPLIER', 'SEND_TO_CUSTOMER', 'SEND_TO_WAREHOUSE_IR'] as const) {
            expect(evaluateOutboundRelease(type).outcome).toBe('OK');
        }
    });
});

describe('Parser upload instruksi', () => {
    it('membaca baris template dan menandai yang bermasalah', () => {
        const rows = parseImportRows([
            IMPORT_HEADERS,
            ['RMA1', null, 'kirim ke merchant', 'Toko A', new Date('2026-12-30T00:00:00Z'), 'JNE', '001234', null, null],
            [null, null, null, null, null, null, null, null, null],
            ['RMA2', null, 'Lempar', null, null, null, null, null, null],
            [12345678901234567, null, 'QC Ulang', null, null, null, null, null, 'x'],
        ]);
        expect(rows).toHaveLength(3);
        expect(rows[0]).toMatchObject({ row: 2, type: 'SEND_TO_MERCHANT', scheduledDate: '2026-12-30', outboundAwb: '001234', error: undefined });
        expect(rows[1].error).toContain('tidak dikenal');
        expect(rows[2].error).toContain('Text');
    });

    it('menolak file yang bukan dari template', () => {
        expect(() => parseImportRows([['RMA', 'Tujuan']])).toThrow('template');
    });
});

describe('matchImportRow (Issue #109, #139)', () => {
    type Item = Parameters<typeof matchImportRow>[0][number];
    const item = (id: string, over: Partial<Item> = {}): Item => ({
        id, arrivalId: null, previousItemId: null, mergedIntoId: null, sku: 'SKU1', outboundReleasedAt: null,
        currentBin: { code: 'NOM-01-01-01', binType: 'NOT_MATCH' }, returnOrder: { rmaNumber: 'RMA1' }, ...over,
    });
    const match = (items: Item[], row: { rmaNumber?: string; sku?: string; storage?: string } = {}) => {
        const result = matchImportRow(items, { rmaNumber: 'rma1', sku: '', storage: '', ...row });
        return 'items' in result ? result.items.map((i) => i.id) : result.problem;
    };

    it('hanya memuat barang pengganti, dengan atau tanpa SKU', () => {
        const items = [
            item('lama', { outboundReleasedAt: new Date() }),
            item('baru', { previousItemId: 'lama', arrivalId: 's2' }),
            item('lain', { returnOrder: { rmaNumber: 'RMA2' } }),
        ];
        expect(match(items)).toEqual(['baru']);
        expect(match(items, { sku: 'sku1' })).toEqual(['baru']);
        expect(match(items, { sku: 'SKU9' })).toMatch(/SKU SKU9 tidak ada/);
        expect(match(items, { rmaNumber: 'RMA9' })).toMatch(/tidak ditemukan/);
        expect(match(items, { rmaNumber: 'RMA2' })).toEqual(['lain']);
    });

    it('barang yang sudah keluar tetap cocok bila tidak ada yang lain, supaya alasannya bisa ditampilkan', () => {
        expect(match([item('keluar', { outboundReleasedAt: new Date() })])).toEqual(['keluar']);
    });

    const stocks = [item('utama'), item('charger', { arrivalId: 's2', currentBin: { code: 'LOG-01-01-01', binType: 'KEEP_LOG' } })];

    it('RMA dengan dua stok wajib menyebut storage-nya', () => {
        expect(match(stocks)).toBe('RMA ini punya lebih dari satu stok: Keep Log, Notmatch. Isi kolom Storage.');
        expect(match(stocks, { storage: 'keep log' })).toEqual(['charger']);
        expect(match(stocks, { storage: 'NOM-01-01-01' })).toEqual(['utama']);
        expect(match(stocks, { storage: 'BKP' })).toMatch(/Tidak ada stok di storage "BKP".*Keep Log, Notmatch/);
    });

    it('stok yang sudah keluar atau disatukan tidak dihitung', () => {
        expect(match([stocks[0], { ...stocks[1], outboundReleasedAt: new Date() }])).toEqual(['utama']);
        expect(match([stocks[0], { ...stocks[1], mergedIntoId: 'utama' }])).toEqual(['utama']);
    });

    it('beberapa SKU dari satu kedatangan (data lama) tetap satu stok', () => {
        expect(match([stocks[0], item('sku2', { sku: 'SKU2' })])).toEqual(['utama', 'sku2']);
    });
});

describe('Eksekusi tiket oleh SC', () => {
    const t = { type: 'RE_QC', status: 'IN_PROGRESS', sentToQcAt: null, inStorage: true } as const;

    it('QC ulang: ambil dari rak, lalu tunggu QC menyimpan hasilnya', () => {
        expect(nextExecutionStep(t)).toBe('PICK_FOR_QC');
        expect(nextExecutionStep({ ...t, status: 'OPEN' })).toBeNull();
        expect(nextExecutionStep({ ...t, sentToQcAt: new Date(), inStorage: false })).toBe('WAITING_QC');
        expect(nextExecutionStep({ ...t, status: 'DONE', sentToQcAt: new Date() })).toBeNull();
    });

    it('relokasi dan pengiriman hanya untuk barang di storage dan tiket yang sudah diterima', () => {
        expect(nextExecutionStep({ ...t, type: 'RELOCATION' })).toBe('RELOCATE');
        expect(nextExecutionStep({ ...t, type: 'SEND_TO_WAREHOUSE_IR' })).toBe('HAND_TO_PACKER');
        expect(nextExecutionStep({ ...t, type: 'RELOCATION', inStorage: false })).toBeNull();
        expect(nextExecutionStep({ ...t, type: 'RELOCATION', status: 'OPEN' })).toBeNull();
    });

    it('siap dikerjakan hanya bila sudah diterima dan barangnya ada di rak (Issue #117)', () => {
        for (const type of ['RE_QC', 'RELOCATION', 'SEND_TO_MERCHANT'] as const) {
            expect(isTicketReady({ ...t, type })).toBe(true);
            expect(isTicketReady({ ...t, type, status: 'OPEN' })).toBe(false);
            expect(isTicketReady({ ...t, type, inStorage: false })).toBe(false);
        }
        expect(isTicketReady({ ...t, sentToQcAt: new Date() })).toBe(false);
        // Isi box yang lain belum siap (Issue #123).
        expect(isTicketReady({ ...t, boxProblem: 'RMA2 belum punya instruksi.' })).toBe(false);
    });

    it('menyarankan "pengganti tukar guling" setelah barang dikirim ke supplier', () => {
        const context = detectRepeatShipmentContext({ rmaNumber: 'R1', returnItems: [{ id: 'i1', arrivalId: null, previousItemId: null, mergedIntoId: null, outboundReleasedAt: new Date(), instructions: [{ type: 'EXCHANGE_SUPPLIER' }] }] });
        expect(context.suggestedShipmentType).toBe('EXCHANGE_REPLACEMENT');
    });
});

describe('QC Ulang (Issue #113)', () => {
    const stored = { graded: true, bin: { binType: 'KEEP_WH' }, position: { stage: 'STORED', label: 'WH-01' } } as const;

    it('hanya untuk barang yang tersimpan di rak dan pernah dinilai', () => {
        expect(reQcIneligibleReason(stored)).toBeNull();
        expect(reQcIneligibleReason({ ...stored, graded: false })).toMatch(/belum pernah dinilai/);
        expect(reQcIneligibleReason({ ...stored, bin: null })).toMatch(/tersimpan di rak/);
        expect(reQcIneligibleReason({ ...stored, bin: { binType: 'OUTBOUND_STAGING' } })).toMatch(/tersimpan di rak/);
        expect(reQcIneligibleReason({ ...stored, position: { stage: 'WAITING_PUTAWAY', label: 'Menunggu Putaway' } })).toMatch(/Menunggu Putaway/);
    });

    it('serah terima butuh hasil scan, atau alasan bila barcode rusak', () => {
        const send = (...items: object[]) => reQcHandoverSchema.safeParse({ receiverId: 'qc', items }).success;
        const scanned = { ticketId: 't1', method: 'SCAN', scannedCode: 'RMA1' };
        expect(send(scanned)).toBe(true);
        expect(send({ ...scanned, scannedCode: undefined })).toBe(false);
        expect(send({ ticketId: 't1', method: 'MANUAL', manualReason: ' abc ' })).toBe(false);
        expect(send({ ticketId: 't1', method: 'MANUAL', manualReason: 'label sobek' })).toBe(true);
        expect(send()).toBe(false);
        expect(send(scanned, scanned)).toBe(false);
        expect(reQcHandoverSchema.safeParse({ receiverId: '', items: [scanned] }).success).toBe(false);
    });
});

describe('Tujuan Relokasi (Issue #145)', () => {
    const rack = { id: 'b1', code: 'LOG-01-01-01', binType: 'KEEP_LOG' };

    it('bin staging ditolak, walaupun bin-nya ada', () => {
        const staging = { id: 'b2', code: 'BIN-OS-001', binType: 'OUTBOUND_STAGING' };
        expect(relocationProblem('bin-os-001', staging, 'b1')).toBe('BIN-OS-001 adalah area Outbound Staging, bukan rak penyimpanan.');
    });

    it('rak lain diterima, kecuali tidak ada atau sudah ditempati barang itu', () => {
        expect(relocationProblem('LOG-01-01-01', rack, 'b9')).toBeNull();
        expect(relocationProblem('LOG-01-01-01', rack, null)).toBeNull();
        expect(relocationProblem('LOG-01-01-01', rack, 'b1')).toBe('Barang sudah ada di bin LOG-01-01-01.');
        expect(relocationProblem('LOG-99', null, 'b1')).toBe('Bin "LOG-99" tidak ditemukan.');
    });
});

describe('releasesHold (Issue #119)', () => {
    it('semua instruksi kirim melepas barang yang HOLD', () => {
        for (const type of SHIPPING_TYPES) {
            expect(releasesHold('HOLD_UNSCHEDULED', type)).toBe(true);
            expect(releasesHold('HOLD_MISMATCH', type)).toBe(true);
        }
    });

    it('Relokasi dan QC Ulang tidak melepas HOLD', () => {
        expect(releasesHold('HOLD_UNSCHEDULED', 'RELOCATION')).toBe(false);
        expect(releasesHold('HOLD_UNSCHEDULED', 'RE_QC')).toBe(false);
    });

    it('barang yang belum diterima Outbound atau sudah Siap Kirim tidak berubah', () => {
        for (const status of ['NOT_APPLICABLE', 'PENDING_SCHEDULE_CHECK', 'MATCHED', 'RELEASED']) {
            expect(releasesHold(status, 'SEND_TO_MERCHANT')).toBe(false);
        }
    });
});

describe('Task RL hanya untuk barang yang berhenti menunggu RL (Issue #141)', () => {
    const rejected = (createdByRole: string) => ({ status: 'REJECTED' as const, createdByRole });

    it('barang yang tersimpan di storage tidak menjadi Task', () => {
        expect(needsInstruction({ packingStatus: 'NOT_APPLICABLE', lastTicket: null })).toBe(false);
        for (const status of ['CANCELLED', 'DONE'] as const) {
            const lastTicket = { status, createdByRole: 'REVERSE_LOGISTIC' };
            expect(needsInstruction({ packingStatus: 'NOT_APPLICABLE', lastTicket })).toBe(false);
        }
    });

    it('barang di jalur Packer atau Outbound tetap menjadi Task', () => {
        for (const packingStatus of ['PENDING_PACKING', 'READY_TO_PACK', 'PACKED', 'HANDED_TO_OUTBOUND']) {
            expect(needsInstruction({ packingStatus, lastTicket: null })).toBe(true);
        }
    });

    it('tiket yang ditolak SC kembali ke pembuatnya: RL dapat Task, permintaan QC tidak', () => {
        expect(needsInstruction({ packingStatus: 'NOT_APPLICABLE', lastTicket: rejected('REVERSE_LOGISTIC') })).toBe(true);
        expect(needsInstruction({ packingStatus: 'NOT_APPLICABLE', lastTicket: rejected('QC_INSPECTOR') })).toBe(false);
    });
});

describe('satu AWB keluar hanya untuk satu RMA (Issue #141)', () => {
    it('AWB yang sama untuk RMA berbeda ditolak, tanpa membedakan huruf dan spasi', () => {
        expect(sharedAwbProblem([{ rmaNumber: 'RMA1', outboundAwb: 'jne1 ' }, { rmaNumber: 'RMA2', outboundAwb: 'JNE1' }])).toBe(
            'AWB JNE1 dipakai RMA1, RMA2. Satu AWB hanya untuk satu RMA.'
        );
    });

    it('AWB kosong, dan dua barang dari RMA yang sama, tidak dianggap ganda', () => {
        expect(sharedAwbProblem([{ rmaNumber: 'RMA1', outboundAwb: '' }, { rmaNumber: 'RMA2', outboundAwb: ' ' }])).toBeNull();
        expect(sharedAwbProblem([{ rmaNumber: 'RMA1', outboundAwb: 'A' }, { rmaNumber: 'RMA1', outboundAwb: 'A' }])).toBeNull();
    });
});
