import React from 'react';
import { prisma } from '@/lib/prisma';
import { RmaStatus } from '@/types/domain';
import { DispositionClientView } from '@/components/disposition/disposition-client-view';

export const metadata = {
  title: 'Disposition Engine & Routing — WRMS',
  description: 'Eksekusi keputusan disposisi akhir barang retur dan pemindahan bin gudang',
};

export default async function DispositionPage() {
  const [orders, bins] = await Promise.all([
    prisma.returnOrder.findMany({
      where: {
        status: {
          in: [RmaStatus.GRADED, RmaStatus.DISPOSITION_PENDING, RmaStatus.SETTLED],
        },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        returnItems: {
          include: {
            currentBin: true,
            inspectionRecords: {
              orderBy: { inspectedAt: 'desc' },
              take: 1,
              include: {
                inspector: { select: { name: true } },
              },
            },
            dispositionActions: {
              orderBy: { executedAt: 'desc' },
              take: 1,
              include: {
                destinationBin: true,
                performedBy: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
    prisma.inventoryBin.findMany({
      orderBy: { code: 'asc' },
    }),
  ]);

  return <DispositionClientView initialOrders={orders as any} bins={bins as any} />;
}
