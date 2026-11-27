import React from 'react';
import { prisma } from '@/lib/prisma';
import { ManifestsClientView } from '@/components/manifests/manifests-client-view';

export const metadata = {
  title: 'History Manifest Serah Terima — WRMS',
  description: 'Arsip surat jalan & bukti manifest serah terima antar checkpoint gudang',
};

export const dynamic = 'force-dynamic';

export default async function ManifestsPage() {
  const [courierManifests, qcManifests] = await Promise.all([
    prisma.handoverManifest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        receivedBy: {
          select: { name: true },
        },
        returnOrders: {
          select: {
            id: true,
            rmaNumber: true,
            trackingNumber: true,
            tradeType: true,
            koliCount: true,
          },
        },
      },
    }),
    prisma.qcHandoverManifest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        handedOverBy: {
          select: { name: true },
        },
        returnOrders: {
          select: {
            id: true,
            rmaNumber: true,
            trackingNumber: true,
            courierName: true,
            koliCount: true,
          },
        },
      },
    }),
  ]);

  return (
    <ManifestsClientView
      initialCourierManifests={courierManifests as any}
      initialQcManifests={qcManifests as any}
    />
  );
}
