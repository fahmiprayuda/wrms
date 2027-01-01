import { describe, expect, it } from 'vitest';
import { parsePickedItems, pickByScan, pickListHtml, pickProblem, scanPick, sortByBin, type PickedItem, type ReQcTicket } from '@/lib/re-qc-picking';

const ticket = (n: number, over: Partial<ReQcTicket> = {}): ReQcTicket => ({
    ticketId: `t${n}`,
    ticketNumber: `TKT-${n}`,
    type: 'RE_QC',
    status: 'IN_PROGRESS',
    sentToQcAt: null,
    position: { stage: 'STORED', label: `WH-0${n}` },
    rmaNumber: `RMA${n}`,
    origin: null,
    storage: 'Notmatch',
    awbs: [`AWB${n}`],
    sku: `SKU${n}`,
    productName: `Produk ${n}`,
    quantity: 1,
    pcsPerQty: null,
    physicalPcs: null,
    binCode: `WH-0${n}`,
    reason: 'cek fungsi',
    box: null,
    investigationId: null,
    ...over,
});
const picked = (n: number): PickedItem => ({ ticketId: `t${n}`, method: 'SCAN', scannedCode: `RMA${n}`, rmaNumber: `RMA${n}`, binCode: `WH-0${n}` });
const investigation = { position: { stage: 'INVESTIGATION', label: 'Investigasi' }, investigationId: 'c1' } as const;

describe('pickProblem', () => {
    it('hanya tiket QC Ulang yang sudah diterima dan barangnya masih di rak', () => {
        expect(pickProblem(ticket(1))).toBeNull();
        expect(pickProblem(ticket(1, { type: 'SEND_TO_CUSTOMER' }))).toMatch(/bukan QC Ulang/);
        expect(pickProblem(ticket(1, { status: 'OPEN' }))).toMatch(/belum diterima/);
        expect(pickProblem(ticket(1, { status: 'CANCELLED' }))).toMatch(/dibatalkan RL.*Kembalikan/);
        expect(pickProblem(ticket(1, { sentToQcAt: new Date() }))).toMatch(/sudah diserahkan/);
        expect(pickProblem(ticket(1, investigation))).toMatch(/sedang dicari/);
        expect(pickProblem(ticket(1, { position: { stage: 'WAITING_PUTAWAY', label: 'Menunggu Putaway' } }))).toMatch(/Menunggu Putaway/);
    });
});

describe('scanPick', () => {
    const tickets = [ticket(1), ticket(2)];

    it('menerima No RMA atau AWB, dan memberi tahu bila sudah di-scan', () => {
        expect(scanPick([], 'rma1', tickets, [])).toMatchObject({ kind: 'picked', items: [{ ticketId: 't1', method: 'SCAN', scannedCode: 'rma1', binCode: 'WH-01' }] });
        expect(scanPick([], 'AWB2', tickets, [])).toMatchObject({ kind: 'picked', items: [{ ticketId: 't2' }] });
        expect(scanPick([picked(1)], 'RMA1', tickets, [])).toMatchObject({ kind: 'warn' });
    });

    it('barang di luar daftar ditolak beserta alasannya', () => {
        expect(scanPick([], 'RMA9', tickets, [])).toMatchObject({ kind: 'error', text: expect.stringContaining('Kembalikan barangnya ke rak') });
        const other = [ticket(1, { type: 'SEND_TO_CUSTOMER' })];
        expect(scanPick([], 'RMA1', other, [])).toMatchObject({ kind: 'error', text: expect.stringContaining('bukan QC Ulang') });
    });

    it('AWB bersama minta No RMA walaupun hanya satu yang ada di daftar', () => {
        const packages = [{ rmaNumber: 'RMA1', trackingNumber: 'AWB1' }, { rmaNumber: 'RMA8', trackingNumber: 'AWB1' }];
        expect(scanPick([], 'AWB1', tickets, packages)).toMatchObject({ kind: 'error', text: expect.stringContaining('RMA8') });
        expect(scanPick([], 'RMA1', tickets, packages)).toMatchObject({ kind: 'picked' });
    });

    it('barang yang sedang dicari dianggap ketemu', () => {
        expect(scanPick([], 'RMA1', [ticket(1, investigation)], [])).toMatchObject({ kind: 'found', ticket: { investigationId: 'c1' } });
    });

    it('tiket aktif didahulukan di atas tiket lama barang yang sama', () => {
        const old = ticket(1, { ticketId: 'lama', status: 'DONE', sentToQcAt: new Date() });
        expect(scanPick([], 'RMA1', [old, ticket(1)], [])).toMatchObject({ kind: 'picked', items: [{ ticketId: 't1' }] });
    });
});

describe('dua barang dari RMA yang sama (Issue #139)', () => {
    const tickets = [ticket(1), ticket(2, { rmaNumber: 'RMA1', origin: 'Follow-up #2 · Kelengkapan', storage: 'Keep Log' })];

    it('satu scan RMA meminta petugas memilih, lalu yang dipilih tercatat dengan kode scan-nya', () => {
        const scanned = scanPick([], 'RMA1', tickets, []);
        expect(scanned).toMatchObject({ kind: 'choose', tickets: [{ ticketId: 't1' }, { ticketId: 't2' }] });
        expect(pickByScan(tickets[1], 'RMA1', tickets)).toMatchObject({ kind: 'picked', items: [{ ticketId: 't2', method: 'SCAN', scannedCode: 'RMA1' }] });
    });

    it('setelah satu diambil tetap ditanyakan, dan setelah keduanya diambil diberi tahu', () => {
        const both = [picked(1), { ...picked(2), rmaNumber: 'RMA1' }];
        expect(scanPick(both.slice(0, 1), 'RMA1', tickets, [])).toMatchObject({ kind: 'choose', tickets: [{ ticketId: 't2' }] });
        expect(scanPick(both, 'RMA1', tickets, [])).toMatchObject({ kind: 'warn' });
    });

    it('AWB paketnya langsung menunjuk satu barang, dan keterangannya ikut dicetak', () => {
        expect(scanPick([], 'AWB2', tickets, [])).toMatchObject({ kind: 'picked', items: [{ ticketId: 't2' }] });
        expect(pickListHtml(tickets, 'x')).toContain('Follow-up #2 · Kelengkapan');
    });
});

describe('daftar ambil', () => {
    it('urut bin secara numerik', () => {
        const list = [ticket(1, { binCode: 'WH-10' }), ticket(2, { binCode: 'WH-2' }), ticket(3, { binCode: 'WH-2', rmaNumber: 'RMA0' })];
        expect(sortByBin(list).map((t) => t.ticketId)).toEqual(['t3', 't2', 't1']);
    });

    it('cetakannya aman dari HTML dan bukan surat jalan', () => {
        const html = pickListHtml([ticket(1, { productName: '<b>Kipas</b>', reason: 'A & B' })], '28 Des 2026');
        expect(html).toContain('&lt;b&gt;Kipas&lt;/b&gt;');
        expect(html).toContain('A &amp; B');
        expect(html).toContain('bukan surat jalan');
    });

    it('membaca hasil scan yang utuh dan membuang yang rusak', () => {
        expect(parsePickedItems(JSON.parse(JSON.stringify([picked(1)])))).toEqual([picked(1)]);
        expect(parsePickedItems([{ ticketId: 't1' }])).toBeNull();
        expect(parsePickedItems('x')).toBeNull();
    });
});

describe('ambil satu box (Issue #123)', () => {
    const box = { id: 'b1', rmaNumbers: ['RMA1', 'RMA2'] };

    it('satu scan mencatat seluruh isi box', () => {
        const result = scanPick([], 'RMA2', [ticket(1, { box }), ticket(2, { box }), ticket(3)], []);
        expect(result).toMatchObject({ kind: 'picked', items: [{ ticketId: 't1', scannedCode: 'RMA2' }, { ticketId: 't2', scannedCode: 'RMA2' }] });
        expect(result.text).toBe('RMA1, RMA2 sudah diambil dari WH-02 (satu box).');
    });

    it('tidak bisa diambil sebagian', () => {
        const text = (mate?: ReQcTicket) => scanPick([], 'RMA1', [ticket(1, { box }), ...(mate ? [mate] : [])], []).text;
        expect(text(ticket(2, { box, status: 'OPEN' }))).toMatch(/RMA1 satu box dengan RMA2, tetapi RMA2 .*belum diterima/);
        expect(text()).toMatch(/RMA2 belum punya tiket QC Ulang/);
        // Tiket lama yang sudah selesai bukan tiket untuk pengambilan ini.
        expect(text(ticket(2, { box, status: 'DONE', sentToQcAt: new Date() }))).toMatch(/RMA2 belum punya tiket QC Ulang/);
    });

    it('daftar ambil menyebut urutan isi box', () => {
        expect(pickListHtml([ticket(2, { box })], 'x')).toContain('Box 2/2');
    });
});
