export const MIN_KOLI = 1;
export const MAX_KOLI = 99;
/** RMA yang berada di box milik RMA lain dengan AWB yang sama, supaya total koli = jumlah box fisik. */
export const MERGED_KOLI = 0;
export const KOLI_RANGE_MESSAGE = `Koli harus ${MIN_KOLI}–${MAX_KOLI}.`;

/** Batas berat sekali timbang, untuk koli dan barang. Angka di atasnya hampir pasti salah ketik atau salah scan. */
export const MAX_WEIGHT_KG = 1000;

export const isValidKoli = (value: number) => Number.isInteger(value) && value >= MIN_KOLI && value <= MAX_KOLI;

export interface BoxInfo {
    koliCount: number;
    /** Terisi bila box berisi lebih dari satu RMA. */
    boxId?: string | null;
    boxIndex?: number | null;
    boxRmaCount?: number | null;
}

/** Urutan RMA dalam box, misalnya "1/2", atau null bila box hanya berisi satu RMA. */
export const boxLabel = (p: BoxInfo) => (p.boxIndex && p.boxRmaCount ? `${p.boxIndex}/${p.boxRmaCount}` : null);

export function koliLabel(p: BoxInfo): string {
    const box = boxLabel(p);
    if (!box) return `${p.koliCount} Koli`;
    return p.koliCount > 1 ? `${box} (${p.koliCount} Koli)` : box;
}
