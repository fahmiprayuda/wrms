import React from 'react';
import { prisma } from '@/lib/prisma';
import { RmaStatus } from '@/types/domain';
import { InspectionClientView } from '@/components/inspection/inspection-client-view';

export const metadata = {
  title: 'QC Inspection & Grading — WRMS',
  description: 'Pemeriksaan kualitas fisik barang retur dan penetapan grade di gudang',
};

export default async function InspectionPage() {
  const orders = await prisma.returnOrder.findMany({
    where: {
      status: {
        in: [
          RmaStatus.UNBOXED,
          RmaStatus.UNDER_INSPECTION,
          RmaStatus.GRADED,
          RmaStatus.DISPOSITION_PENDING,
          RmaStatus.SETTLED,
        ],
      },
    },
    orderBy: [
      { updatedAt: 'desc' },
    ],
    include: {
      returnItems: {
        include: {
          inspectionRecords: {
            orderBy: { inspectedAt: 'desc' },
            take: 1,
            include: {
              inspector: {
                select: { name: true, email: true },
              },
            },
          },
          currentBin: true,
        },
      },
      handoverManifest: {
        select: {
          id: true,
          manifestNumber: true,
          driverName: true,
        },
      },
      receivedBy: {
        select: { name: true },
      },
    },
  });

  return <InspectionClientView initialOrders={orders as any} />;
}
