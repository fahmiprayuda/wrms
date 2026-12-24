/** Template, parser, dan validasi file import data retur ke Master Data (Issue #53). */
import { z } from 'zod';

export const MASTER_IMPORT_HEADERS = [
    'No RMA', 'No Order Item', 'No AWB', 'Kurir', 'Nama Pengirim', 'Kontak Pengirim', 'Trade Type',
    'Jumlah Koli', 'Alasan Retur', 'SKU', 'Nama Produk', 'Qty', 'Nama Merchant',
];
export const MAX_MASTER_IMPORT_ROWS = 5000;
export const MAX_MASTER_IMPORT_BYTES = 2 * 1024 * 1024;

const OWNERSHIP = { TD: 'FIRST_PARTY', TC: 'FBB', CC: 'MERCHANT' } as const;

/** Titik koma supaya Excel berbahasa Indonesia langsung memecahnya per kolom. BOM agar terbaca UTF-8. */
export const buildTemplateCsv = () => `\uFEFF${MASTER_IMPORT_HEADERS.join(';')}\r\n`;

function detectDelimiter(text: string) {
    const header = text.split(/\r?\n/, 1)[0];
    return header.split(';').length > header.split(',').length ? ';' : ',';
}

/** CSV (RFC 4180): tanda kutip, pemisah dan baris baru di dalam kutip. */
export function parseCsv(input: string): string[][] {
    const text = input.replace(/^\uFEFF/, '');
    const delimiter = detectDelimiter(text);
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;

    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (quoted) {
            if (char !== '"') cell += char;
            else if (text[i + 1] === '"') {
                cell += '"';
                i++;
            } else quoted = false;
        } else if (char === '"' && cell === '') quoted = true;
        else if (char === delimiter) {
            row.push(cell);
            cell = '';
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && text[i + 1] === '\n') i++;
            rows.push([...row, cell]);
            row = [];
            cell = '';
        } else cell += char;
    }
    if (quoted) throw new Error('File CSV rusak: ada tanda kutip yang tidak ditutup.');
    if (cell !== '' || row.length > 0) rows.push([...row, cell]);
    return rows;
}

const required = (name: string) => z.string().min(1, `${name} kosong.`).max(200, `${name} terlalu panjang.`);
const optional = z.string().max(500, 'Teks terlalu panjang.');
const positiveInt = (name: string) =>
    z.string().regex(/^[1-9]\d{0,5}$/, `${name} harus bilangan bulat minimal 1.`).transform(Number);
/** Excel menulis angka panjang sebagai 1,23E+15; digit aslinya sudah hilang. */
const identifier = (name: string) =>
    required(name)
        .refine((v) => !/^\d+([.,]\d+)?E\+\d+$/i.test(v), `${name} berubah jadi notasi ilmiah. Format kolomnya sebagai Text.`)
        .transform((v) => v.toUpperCase());

const rowSchema = z
    .object({
        rmaNumber: identifier('No RMA'),
        orderItemId: optional,
        trackingNumber: identifier('No AWB'),
        courierName: required('Kurir'),
        senderName: required('Nama Pengirim'),
        senderContact: optional,
        tradeType: z
            .string()
            .transform((v) => v.toUpperCase())
            .pipe(z.enum(['TD', 'TC', 'CC'], 'Trade Type harus TD, TC, atau CC.')),
        expectedKoli: z.preprocess((v) => v || '1', positiveInt('Jumlah Koli')),
        returnReason: optional,
        sku: required('SKU'),
        productName: required('Nama Produk'),
        quantity: positiveInt('Qty'),
        merchantName: optional,
    })
    .refine((r) => r.tradeType === 'TD' || r.merchantName !== '', 'Nama Merchant wajib untuk TC dan CC.');

const FIELDS = [
    'rmaNumber', 'orderItemId', 'trackingNumber', 'courierName', 'senderName', 'senderContact', 'tradeType',
    'expectedKoli', 'returnReason', 'sku', 'productName', 'quantity', 'merchantName',
] as const;
const ORDER_FIELDS = [
    'orderItemId', 'trackingNumber', 'courierName', 'senderName', 'senderContact', 'tradeType', 'expectedKoli', 'returnReason',
] as const;

export interface ImportItem {
    sku: string;
    productName: string;
    quantity: number;
    tradeType: 'TD' | 'TC' | 'CC';
    ownershipType: 'FIRST_PARTY' | 'FBB' | 'MERCHANT';
    merchantName: string | null;
}

export interface ImportOrder {
    rmaNumber: string;
    orderItemId: string | null;
    trackingNumber: string;
    courierName: string;
    senderName: string;
    senderContact: string;
    tradeType: 'TD' | 'TC' | 'CC';
    expectedKoli: number;
    returnReason: string | null;
    /** Nomor baris di file, untuk pesan penolakan. */
    rows: number[];
    items: ImportItem[];
}

export interface ImportRejection {
    row: number;
    rmaNumber: string;
    reason: string;
}

const text = (cell: unknown) => (cell == null ? '' : String(cell).trim());

/** Kelompokkan baris per RMA. Satu baris salah membuat seluruh RMA-nya ditolak. */
export function parseMasterImport(data: unknown[][]): { orders: ImportOrder[]; rejected: ImportRejection[] } {
    const header = (data[0] ?? []).map((c) => text(c).toLowerCase());
    if (MASTER_IMPORT_HEADERS.some((h, i) => header[i] !== h.toLowerCase())) {
        throw new Error('Format file tidak sesuai. Gunakan template dari tombol "Unduh Template".');
    }
    const lines = data
        .slice(1)
        .map((cells, i) => ({ cells, row: i + 2 }))
        .filter(({ cells }) => cells.some((c) => text(c) !== ''));
    if (lines.length === 0) throw new Error('File tidak berisi data.');
    if (lines.length > MAX_MASTER_IMPORT_ROWS) throw new Error(`Maksimal ${MAX_MASTER_IMPORT_ROWS} baris per file.`);

    const orders = new Map<string, ImportOrder>();
    const errors = new Map<number, string>();
    const rowsByRma = new Map<string, number[]>();

    for (const { cells, row } of lines) {
        const raw = Object.fromEntries(FIELDS.map((field, i) => [field, text(cells[i])]));
        const rma = raw.rmaNumber.toUpperCase();
        const key = rma || `baris-${row}`;
        rowsByRma.set(key, [...(rowsByRma.get(key) ?? []), row]);

        // Angka di atas 2^53 dari sel Excel sudah kehilangan digit saat dibaca.
        if (cells.some((c) => typeof c === 'number' && Number.isInteger(c) && !Number.isSafeInteger(c))) {
            errors.set(row, 'Angka terlalu panjang. Format sel sebagai Text lalu ketik ulang.');
            continue;
        }
        const parsed = rowSchema.safeParse(raw);
        if (!parsed.success) {
            errors.set(row, parsed.error.issues[0].message);
            continue;
        }

        const { sku, productName, quantity, merchantName, ...head } = parsed.data;
        const order: ImportOrder = orders.get(key) ?? {
            ...head,
            orderItemId: head.orderItemId || null,
            returnReason: head.returnReason || null,
            rows: [],
            items: [],
        };
        const differs = ORDER_FIELDS.find((f) => (order[f] ?? '') !== head[f]);
        if (differs) {
            errors.set(row, `${MASTER_IMPORT_HEADERS[FIELDS.indexOf(differs)]} berbeda dengan baris lain untuk RMA yang sama.`);
            continue;
        }
        if (order.items.some((i) => i.sku.toUpperCase() === sku.toUpperCase())) {
            errors.set(row, `SKU ${sku} dobel dalam RMA ini.`);
            continue;
        }
        order.rows.push(row);
        order.items.push({
            sku,
            productName,
            quantity,
            tradeType: head.tradeType,
            ownershipType: OWNERSHIP[head.tradeType],
            merchantName: head.tradeType === 'TD' ? null : merchantName,
        });
        orders.set(key, order);
    }

    const awbOwners = new Map<string, string[]>();
    for (const o of orders.values()) awbOwners.set(o.trackingNumber, [...(awbOwners.get(o.trackingNumber) ?? []), o.rmaNumber]);

    const valid: ImportOrder[] = [];
    const rejected: ImportRejection[] = [];
    for (const [key, rows] of rowsByRma) {
        const order = orders.get(key);
        const sharedAwb = order && awbOwners.get(order.trackingNumber)!.length > 1;
        const hasError = rows.some((r) => errors.has(r));
        if (order && !hasError && !sharedAwb) {
            valid.push(order);
            continue;
        }
        const rmaNumber = key.startsWith('baris-') ? '' : key;
        for (const row of rows) {
            const reason =
                errors.get(row) ??
                (sharedAwb ? `AWB ${order.trackingNumber} dipakai lebih dari satu RMA di file ini.` : 'Baris lain pada RMA ini salah.');
            rejected.push({ row, rmaNumber, reason });
        }
    }
    return { orders: valid, rejected: rejected.sort((a, b) => a.row - b.row) };
}

export interface ExistingOrder {
    rmaNumber: string;
    orderItemId: string | null;
    trackingNumber: string;
    courierName: string;
    senderName: string;
    senderContact: string;
    tradeType: string;
    expectedKoli: number;
    returnReason: string | null;
    items: { sku: string; productName: string; quantity: number; tradeType: string; ownershipType: string; merchantName: string | null }[];
}

const fingerprint = (o: ExistingOrder) =>
    JSON.stringify([
        ORDER_FIELDS.map((f) => o[f] ?? ''),
        o.items
            .map((i) => JSON.stringify([i.sku, i.productName, i.quantity, i.tradeType, i.ownershipType, i.merchantName ?? '']))
            .sort(),
    ]);

/** Bandingkan isi file dengan Master Data: baru, diperbarui, tidak berubah, atau AWB bentrok. */
export function classifyImport(orders: ImportOrder[], existing: ExistingOrder[]) {
    const byRma = new Map(existing.map((o) => [o.rmaNumber, o]));
    const awbOwner = new Map(existing.map((o) => [o.trackingNumber, o.rmaNumber]));
    const created: ImportOrder[] = [];
    const updated: ImportOrder[] = [];
    const unchanged: ImportOrder[] = [];
    const rejected: ImportRejection[] = [];

    for (const order of orders) {
        const owner = awbOwner.get(order.trackingNumber);
        if (owner && owner !== order.rmaNumber) {
            const reason = `AWB ${order.trackingNumber} sudah dipakai ${owner}.`;
            rejected.push(...order.rows.map((row) => ({ row, rmaNumber: order.rmaNumber, reason })));
            continue;
        }
        const current = byRma.get(order.rmaNumber);
        if (!current) created.push(order);
        else if (fingerprint(current) === fingerprint(order)) unchanged.push(order);
        else updated.push(order);
    }
    return { created, updated, unchanged, rejected };
}
