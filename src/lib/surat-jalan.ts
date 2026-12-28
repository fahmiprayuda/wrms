/** Format surat jalan yang sama untuk semua serah terima (Issue #49). Murni, aman di client. */
import type { ItemPcs, QtyWithPcs } from '@/lib/units';

export const SURAT_JALAN_TITLES = {
    'kurir-inbound': 'KURIR KE INBOUND',
    'inbound-qc': 'INBOUND KE QC',
    'qc-sc': 'QC KE STOCK CONTROL',
    packer: 'KE PACKER',
    'packer-outbound': 'PACKER KE OUTBOUND',
    'outbound-kurir': 'OUTBOUND KE KURIR',
    'qc-ulang': 'QC ULANG',
} as const;
export type SuratJalanType = keyof typeof SURAT_JALAN_TITLES;

export const isSuratJalanType = (v: string): v is SuratJalanType => Object.hasOwn(SURAT_JALAN_TITLES, v);
export const suratJalanHref = (type: SuratJalanType, id: string) => `/surat-jalan/${type}/${id}`;

/** Catatan manifest yang menandai barang diserahkan Stock Control (bukan QC) ke Packer. */
export const SC_PACKER_NOTE = 'Instruksi RL (dari Stock Control)';

export interface SuratJalan {
    title: string;
    number: string;
    createdAt: Date;
    from: { role: string; name: string };
    to: { role: string; name: string };
    meta: [string, string][];
    columns: string[];
    rows: (string | number)[][];
    /** Kolom yang selnya digabung untuk baris berurutan dengan kunci yang sama. */
    merge?: { columns: number[]; keys: (string | null)[] };
    totals: string[];
    notes: string | null;
}

/**
 * Barang yang ikut serah terima QC -> Stock Control pada saat itu. Manifestnya hanya tertaut ke
 * RMA/kedatangan, jadi barang yang datang belakangan, sudah keluar, atau berada di jalur Packer
 * waktu itu harus disaring supaya cetak ulang sama dengan aslinya.
 */
export function wasOnScRoute(
    item: {
        createdAt: Date;
        outboundReleasedAt: Date | null;
        packerHandoverAt: Date | null;
        shipOutDecidedAt: Date[];
    },
    at: Date
): boolean {
    const before = (d: Date | null) => d !== null && d <= at;
    return (
        item.createdAt <= at &&
        !before(item.outboundReleasedAt) &&
        !before(item.packerHandoverAt) &&
        !item.shipOutDecidedAt.some(before)
    );
}

/** Qty dan isi barang saat diserahkan, supaya cetak ulang tetap sama setelah QC mengoreksinya. `inspectionRecords` terbaru di atas. */
export function countAt(
    item: { quantity: number; inspectionRecords: (ItemPcs & { inspectedAt: Date; physicalQuantity: number | null })[] },
    at: Date
): QtyWithPcs {
    const result = item.inspectionRecords.find((r) => r.inspectedAt <= at);
    return {
        quantity: result?.physicalQuantity ?? item.quantity,
        pcsPerQty: result?.pcsPerQty ?? null,
        physicalPcs: result?.physicalPcs ?? null,
    };
}

export const sumQty = (items: { quantity: number }[]) => items.reduce((n, i) => n + i.quantity, 0);
export const formatKg = (kg: number | null | undefined) => (kg == null ? '-' : `${Number(kg.toFixed(3))} kg`);

/** Jumlah baris yang digabung per baris: 1 = biasa, 0 = sudah tercakup baris di atasnya. */
export function mergedRowSpans(keys: (string | null)[]): number[] {
    return keys.map((key, i) => {
        if (key === null) return 1;
        if (i > 0 && keys[i - 1] === key) return 0;
        const end = keys.findIndex((k, j) => j > i && k !== key);
        return (end === -1 ? keys.length : end) - i;
    });
}
