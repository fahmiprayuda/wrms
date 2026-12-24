import React from 'react';
import { prisma } from '@/lib/prisma';
import { RmaStatus } from '@/types/domain';
import { PutawayService } from '@/services/putaway-service';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';
import { DispositionClientView } from '@/components/disposition/disposition-client-view';

export const metadata = {
  title: 'Stock Control & Putaway Storage — WRMS',
  description: 'Penerimaan serah terima QC dan eksekusi penyimpanan bin gudang',
};

export const dynamic = 'force-dynamic';

export default async function DispositionPage() {
  const [orders, bins, checklists, putawayItems] = await Promise.all([
    prisma.returnOrder.findMany({
      where: {
        status: {
          in: [RmaStatus.GRADED, RmaStatus.DISPOSITION_PENDING, RmaStatus.SETTLED],
        },
        warehouseReceivedAt: { not: null },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        returnItems: {
          orderBy: { createdAt: 'asc' },
          include: {
            dispositionActions: {
              orderBy: { executedAt: 'desc' },
              take: 1,
              include: { destinationBin: { select: { code: true } } },
            },
          },
        },
      },
    }),
    prisma.inventoryBin.findMany({
      orderBy: { code: 'asc' },
    }),
    WarehouseHandoverService.getPendingChecklists(),
    PutawayService.getQueue(),
  ]);

  return (
    <DispositionClientView
      orders={orders}
      bins={bins}
      putawayItems={putawayItems}
      pendingChecklistCount={checklists.length}
    />
  );
}
