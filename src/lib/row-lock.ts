import { Prisma } from '@prisma/client';

/**
 * Kunci baris RMA sampai transaksi selesai, supaya perubahan hasil QC, serah terima, dan putaway
 * pada RMA yang sama berjalan bergantian. Urutannya tetap supaya transaksi tidak saling mengunci.
 */
export async function lockOrders(tx: Prisma.TransactionClient, orderIds: string[]): Promise<void> {
  await tx.$queryRaw`SELECT id FROM return_orders WHERE id IN (${Prisma.join(orderIds)}) ORDER BY id FOR UPDATE`;
}

export async function lockOrdersOfItems(tx: Prisma.TransactionClient, itemIds: string[]): Promise<void> {
  const items = await tx.returnItem.findMany({ where: { id: { in: itemIds } }, select: { returnOrderId: true } });
  if (items.length > 0) await lockOrders(tx, items.map((i) => i.returnOrderId));
}
