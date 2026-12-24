export const MIN_KOLI = 1;
export const MAX_KOLI = 99;
export const KOLI_RANGE_MESSAGE = `Koli harus ${MIN_KOLI}–${MAX_KOLI}.`;

export const isValidKoli = (value: number) => Number.isInteger(value) && value >= MIN_KOLI && value <= MAX_KOLI;
