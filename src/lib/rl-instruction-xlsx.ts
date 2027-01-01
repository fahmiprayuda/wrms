/** Template dan parser file upload instruksi RL. */
import type { Row } from 'write-excel-file/node';
import { currentItems } from '@/lib/qc-result';
import { storageLabel } from '@/lib/storage';
import { INSTRUCTION_TYPES, INSTRUCTION_TYPE_LABELS, type InstructionType } from '@/lib/rl-instruction';

export const IMPORT_HEADERS = [
    'No RMA', 'SKU (opsional)', 'Jenis Instruksi', 'Tujuan', 'Tanggal Pickup', 'Logistik', 'AWB', 'Bin Tujuan', 'Alasan', 'Storage (opsional)',
];
export const MAX_IMPORT_ROWS = 1000;

export function buildTemplateSheets(): { sheet: string; data: Row[]; columns: { width: number }[] }[] {
    const header = (values: string[]): Row => values.map((value) => ({ value, fontWeight: 'bold' as const }));
    return [
        { sheet: 'Instruksi', data: [header(IMPORT_HEADERS)], columns: IMPORT_HEADERS.map(() => ({ width: 22 })) },
        {
            sheet: 'Petunjuk',
            columns: [{ width: 32 }, { width: 70 }],
            data: [
                header(['Jenis Instruksi (salin persis)', 'Kolom wajib']),
                ...INSTRUCTION_TYPES.map((t): Row => [
                    { value: INSTRUCTION_TYPE_LABELS[t] },
                    { value: t === 'RELOCATION' ? 'Bin Tujuan, Alasan' : t === 'RE_QC' ? 'Alasan' : 'Tujuan, Tanggal Pickup (YYYY-MM-DD, paling awal hari ini)' },
                ]),
                [{ value: 'SKU kosong = semua barang dalam RMA tersebut.' }],
                [{ value: 'Storage wajib diisi bila RMA punya lebih dari satu stok, misalnya Keep Log. Selain itu boleh kosong.' }],
            ],
        },
    ];
}

export interface ImportRow {
    row: number;
    rmaNumber: string;
    sku: string;
    type: InstructionType | null;
    typeText: string;
    destinationName: string;
    scheduledDate: string;
    logisticsPartner: string;
    outboundAwb: string;
    destinationBinCode: string;
    reason: string;
    /** Storage tempat stoknya sekarang, untuk RMA yang punya lebih dari satu stok (Issue #139). */
    storage: string;
    error?: string;
}

const text = (cell: unknown) => (cell == null ? '' : String(cell).trim());

function toDateText(cell: unknown): string {
    if (cell instanceof Date) return cell.toISOString().slice(0, 10);
    return text(cell);
}

/** Baris pertama harus header template. Baris kosong dilewati. */
export function parseImportRows(data: unknown[][]): ImportRow[] {
    const header = (data[0] ?? []).map((c) => text(c).toLowerCase());
    if (IMPORT_HEADERS.some((h, i) => header[i] !== h.toLowerCase())) {
        throw new Error('Format file tidak sesuai. Gunakan template dari tombol "Unduh Template".');
    }

    const rows = data
        .slice(1)
        .map((cells, i) => ({ cells, row: i + 2 }))
        .filter(({ cells }) => cells.some((c) => text(c) !== ''));

    if (rows.length > MAX_IMPORT_ROWS) throw new Error(`Maksimal ${MAX_IMPORT_ROWS} baris per file.`);

    return rows.map(({ cells, row }) => {
        const [rma, sku, typeCell, destination, date, logistics, awb, bin, reason, storage] = cells;
        const typeText = text(typeCell);
        const type = INSTRUCTION_TYPES.find((t) => INSTRUCTION_TYPE_LABELS[t].toLowerCase() === typeText.toLowerCase()) ?? null;
        // Angka di atas 2^53 sudah kehilangan digit saat dibaca, jadi tidak boleh dipakai.
        const lossyNumber = [rma, awb].some((c) => typeof c === 'number' && !Number.isSafeInteger(c));
        return {
            row,
            rmaNumber: text(rma),
            sku: text(sku),
            type,
            typeText,
            destinationName: text(destination),
            scheduledDate: toDateText(date),
            logisticsPartner: text(logistics),
            outboundAwb: text(awb),
            destinationBinCode: text(bin),
            reason: text(reason),
            storage: text(storage),
            error: !text(rma)
                ? 'No RMA kosong.'
                : lossyNumber
                  ? 'No RMA/AWB terlalu panjang sebagai angka. Format sel sebagai Text lalu ketik ulang.'
                  : !type
                    ? `Jenis instruksi "${typeText}" tidak dikenal.`
                    : undefined,
        };
    });
}

interface MatchableItem {
    id: string;
    arrivalId: string | null;
    previousItemId: string | null;
    mergedIntoId: string | null;
    sku: string;
    outboundReleasedAt: Date | null;
    currentBin: { code: string; binType: string } | null;
    returnOrder: { rmaNumber: string };
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Nama stok di kolom Storage. Kode raknya juga diterima. */
const stockName = (item: MatchableItem) => storageLabel(item.currentBin) ?? 'belum di rak';

/**
 * Barang yang dimaksud sebuah baris. SKU kosong berarti semua barang di RMA, kecuali yang sudah punya pengganti.
 * RMA dengan lebih dari satu stok wajib menyebut storage-nya, supaya instruksi tidak mengenai dua stok sekaligus.
 */
export function matchImportRow<T extends MatchableItem>(
    items: T[],
    row: { rmaNumber: string; sku: string; storage: string }
): { items: T[] } | { problem: string } {
    const ofOrder = currentItems(items).filter((i) => same(i.returnOrder.rmaNumber, row.rmaNumber));
    if (ofOrder.length === 0) return { problem: 'RMA tidak ditemukan atau belum punya data barang.' };
    const bySku = ofOrder.filter((i) => !row.sku || same(i.sku, row.sku));
    if (bySku.length === 0) return { problem: `SKU ${row.sku} tidak ada di RMA ini.` };

    const inside = bySku.filter((i) => !i.outboundReleasedAt);
    const stocks = [...new Set((inside.length > 0 ? inside : bySku).map(stockName))].sort();
    if (row.storage) {
        const found = inside.filter((i) => same(stockName(i), row.storage) || (i.currentBin && same(i.currentBin.code, row.storage)));
        return found.length > 0 ? { items: found } : { problem: `Tidak ada stok di storage "${row.storage}". Stok RMA ini: ${stocks.join(', ')}.` };
    }
    if (new Set(inside.map((i) => i.arrivalId)).size > 1) {
        return { problem: `RMA ini punya lebih dari satu stok: ${stocks.join(', ')}. Isi kolom Storage.` };
    }
    return { items: inside.length > 0 ? inside : bySku };
}
