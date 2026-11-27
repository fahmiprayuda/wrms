import React from 'react';
import { prisma } from '@/lib/prisma';
import { InboundClientView } from '@/components/inbound/inbound-client-view';

export const metadata = {
  title: 'Inbound & Serah Terima Kurir — WRMS',
  description: 'Proses serah terima fisik kurir ekspedisi, riwayat manifest, dan handover ke tim QC',
};

export default async function InboundPage() {
  const [manifests, receivedOrders] = await Promise.all([
    prisma.handoverManifest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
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
    prisma.returnOrder.findMany({
      where: { isHandoverComplete: true },
      orderBy: [{ handoverAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        handoverManifest: {
          select: {
            id: true,
            manifestNumber: true,
            logisticsPartner: true,
            driverName: true,
          },
        },
      },
    }),
  ]);

  return (
    <InboundClientView
      initialManifests={manifests as any}
      initialReceivedOrders={receivedOrders as any}
    />
  );
}
