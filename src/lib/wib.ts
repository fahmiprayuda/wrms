/**
 * Gudang beroperasi di WIB (UTC+7, tanpa DST).
 * Semua "tanggal operasional" (register, nomor dokumen, hitungan urut harian) memakai helper ini,
 * bukan zona waktu server dan bukan UTC.
 */
export const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Tanggal kalender WIB dalam format YYYY-MM-DD. */
export function todayInWib(now: Date = new Date()): string {
    return new Date(now.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

/** Tanggal WIB dalam format YYYYMMDD, untuk nomor dokumen. */
export function wibDateStamp(now: Date = new Date()): string {
    return todayInWib(now).replace(/-/g, '');
}

/** Momen 00:00 WIB pada hari berjalan, untuk menghitung nomor urut harian. */
export function startOfWibDay(now: Date = new Date()): Date {
    return new Date(`${todayInWib(now)}T00:00:00+07:00`);
}
