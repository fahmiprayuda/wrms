import React from 'react';
import { prisma } from '@/lib/prisma';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';
import { QcHandoverClientView } from '@/components/warehouse-handover/qc-handover-client-view';

export const metadata = {
  title: 'Handover QC ke Stock Control — WRMS',
  description: 'Serah terima & penimbangan berat produk selesai QC menuju tim Stock Control',
};

export const dynamic = 'force-dynamic';

export default async function QcHandoverPage() {
  const [readyOrders, manifests, staff, bins, discrepancies] = await Promise.all([
    WarehouseHandoverService.getReadyForScHandover(),
    WarehouseHandoverService.getWarehouseManifests(),
    WarehouseHandoverService.getWarehouseStaff(),
    prisma.inventoryBin.findMany({ orderBy: { code: 'asc' } }),
    WarehouseHandoverService.getScDiscrepancies(),
  ]);

  return (
    <QcHandoverClientView
      initialReadyOrders={readyOrders as any}
      initialManifests={manifests as any}
      staff={staff as any}
      bins={bins as any}
      initialDiscrepancies={discrepancies as any}
    />
  );
}
