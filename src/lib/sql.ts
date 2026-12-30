/** Potongan SQL untuk query mentah. Hanya untuk server. */
import { Prisma } from '@prisma/client';

/** Kolom waktu tersimpan sebagai UTC tanpa zona, jadi pembandingnya tidak boleh ikut zona waktu sesi database. */
export const utc = (date: Date) => Prisma.sql`CAST(${date.toISOString().slice(0, 23)}::text AS timestamp)`;
