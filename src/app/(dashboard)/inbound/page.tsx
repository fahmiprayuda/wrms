import React from 'react';
import { prisma } from '@/lib/prisma';
import { InboundClientView } from '@/components/inbound/inbound-client-view';

export const metadata = {
  title: 'Inbound & Serah Terima Kurir — WRMS',
  description: 'Proses serah terima fisik kurir ekspedisi, riwayat manifest, dan handover ke tim QC',
};

export default async function InboundPage() {
  const receivedOrders = await prisma.returnOrder.findMany({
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
  });

  return <InboundClientView initialReceivedOrders={receivedOrders as any} />;
}
