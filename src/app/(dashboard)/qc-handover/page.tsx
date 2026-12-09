import React from 'react';
import { prisma } from '@/lib/prisma';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';
import { PackerService } from '@/services/packer-service';
import { QcHandoverLanes } from '@/components/warehouse-handover/qc-handover-lanes';

export const metadata = {
  title: 'QC Handover — WRMS',
  description:
    'Serah terima barang selesai QC: jalur Stock Control (non-ship-out) dan jalur Packer (ship-out)',
};

export const dynamic = 'force-dynamic';

export default async function QcHandoverPage() {
  const [
    readyOrders,
    manifests,
    staff,
    bins,
    discrepancies,
    packerPending,
    packerStaff,
    packerManifests,
  ] = await Promise.all([
    WarehouseHandoverService.getReadyForScHandover(),
    WarehouseHandoverService.getWarehouseManifests(),
    WarehouseHandoverService.getWarehouseStaff(),
    prisma.inventoryBin.findMany({ orderBy: { code: 'asc' } }),
    WarehouseHandoverService.getScDiscrepancies(),
    PackerService.getPendingPackingQueue(),
    PackerService.getPackerStaff(),
    PackerService.getPackerManifestsForQc(),
  ]);

  return (
    <QcHandoverLanes
      initialReadyOrders={readyOrders as any}
      initialManifests={manifests as any}
      staff={staff as any}
      bins={bins as any}
      initialDiscrepancies={discrepancies as any}
      packerPendingItems={packerPending as any}
      packerStaff={packerStaff as any}
      packerWaitingManifests={packerManifests.waiting as any}
      packerHistoryManifests={packerManifests.history as any}
    />
  );
}
