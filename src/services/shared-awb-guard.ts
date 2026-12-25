import type { Prisma } from '@prisma/client';
import { isSameCode, sharedAwbMessage } from '@/lib/shared-awb';

/** Scan AWB tidak membuktikan RMA mana yang diterima bila AWB itu membawa beberapa RMA. */
export async function assertNotSharedAwb(tx: Prisma.TransactionClient, scannedCode: string, rmaNumber: string) {
  if (isSameCode(scannedCode, rmaNumber)) return;
  const sameAwb = { trackingNumber: { equals: scannedCode.trim(), mode: 'insensitive' as const } };
  const orders = await tx.returnOrder.findMany({
    where: { OR: [sameAwb, { shipments: { some: sameAwb } }] },
    select: { rmaNumber: true },
  });
  if (orders.length > 1) throw new Error(sharedAwbMessage(scannedCode, orders.map((o) => o.rmaNumber)));
}
