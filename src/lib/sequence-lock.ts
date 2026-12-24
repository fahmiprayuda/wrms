import type { Prisma } from '@prisma/client';

/**
 * Kunci penomoran harian (Issue #55). Nomor dibuat dari count() + 1, jadi transaksi dengan
 * prefix yang sama harus antre. Kunci lepas otomatis saat transaksi selesai.
 */
export async function lockSequence(tx: Prisma.TransactionClient, prefix: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
}
