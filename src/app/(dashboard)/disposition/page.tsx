import React from 'react';
import { prisma } from '@/lib/prisma';
import { RmaStatus } from '@/types/domain';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';
import { DispositionClientView } from '@/components/disposition/disposition-client-view';

export const metadata = {
  title: 'Stock Control & Putaway Storage — WRMS',
  description: 'Penerimaan serah terima QC dan eksekusi penyimpanan bin gudang',
};

export const dynamic = 'force-dynamic';

export default async function DispositionPage() {
  const [orders, bins, incomingManifests] = await Promise.all([
    prisma.returnOrder.findMany({
      where: {
        status: {
          in: [RmaStatus.GRADED, RmaStatus.DISPOSITION_PENDING, RmaStatus.SETTLED],
        },
        warehouseReceivedAt: { not: null },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        warehouseHandoverManifest: {
          select: {
            manifestNumber: true,
            receivedByScName: true,
          },
        },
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
    WarehouseHandoverService.getWarehouseManifests(),
  ]);

  return (
    <DispositionClientView
      initialOrders={orders as any}
      bins={bins as any}
      incomingManifests={incomingManifests as any}
    />
  );
}
