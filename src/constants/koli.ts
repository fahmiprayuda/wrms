export const MIN_KOLI = 1;
export const MAX_KOLI = 99;
/** RMA yang berada di box milik RMA lain dengan AWB yang sama, supaya total koli = jumlah box fisik. */
export const MERGED_KOLI = 0;
export const KOLI_RANGE_MESSAGE = `Koli harus ${MIN_KOLI}–${MAX_KOLI}.`;

export const isValidKoli = (value: number) => Number.isInteger(value) && value >= MIN_KOLI && value <= MAX_KOLI;

export const koliLabel = (value: number) => (value === MERGED_KOLI ? 'Gabung' : `${value} Koli`);
