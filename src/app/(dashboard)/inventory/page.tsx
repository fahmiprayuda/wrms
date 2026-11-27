import React from 'react';
import { prisma } from '@/lib/prisma';
import { InventoryClientView } from '@/components/inventory/inventory-client-view';

export const metadata = {
  title: 'Inventory Bins — WRMS',
  description: 'Monitoring kapasitas rak dan daftar barang di setiap zona bin gudang',
};

export default async function InventoryPage() {
  const bins = await prisma.inventoryBin.findMany({
    orderBy: { code: 'asc' },
    include: {
      currentItems: {
        include: {
          returnOrder: {
            select: {
              rmaNumber: true,
              status: true,
            },
          },
        },
      },
    },
  });

  return <InventoryClientView bins={bins as any} />;
}
