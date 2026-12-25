import React from 'react';
import { prisma } from '@/lib/prisma';
import { InboundClientView } from '@/components/inbound/inbound-client-view';

export const metadata = {
  title: 'Inbound & Serah Terima Kurir — WRMS',
  description: 'Proses serah terima fisik kurir ekspedisi, riwayat manifest, dan handover ke tim QC',
};

export default async function InboundPage() {
  const [shipments, legacyOrders] = await Promise.all([
    prisma.returnShipment.findMany({
      orderBy: [{ handoverAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        returnOrder: {
          select: {
            id: true,
            rmaNumber: true,
            status: true,
          },
        },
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
    prisma.returnOrder.findMany({
      where: {
        isHandoverComplete: true,
        shipments: { none: {} },
      },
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

  const receivedEntries = [
    ...shipments.map((sh) => ({
      id: sh.id,
      orderId: sh.returnOrder.id,
      shipmentId: sh.id,
      shipmentSeq: sh.shipmentSeq,
      shipmentType: sh.shipmentType,
      rmaNumber: sh.returnOrder.rmaNumber,
      trackingNumber: sh.trackingNumber,
      courierName: sh.courierName,
      koliCount: sh.koliCount,
      boxId: sh.boxId,
      boxIndex: sh.boxIndex,
      boxRmaCount: sh.boxRmaCount,
      status: sh.qcHandoverAt ? (sh.returnOrder.status === 'RECEIVED' ? 'UNDER_INSPECTION' : sh.returnOrder.status) : 'RECEIVED',
      isPendingQc: !sh.qcHandoverAt,
      handoverAt: sh.handoverAt,
      qcHandoverAt: sh.qcHandoverAt,
      handoverManifest: sh.handoverManifest,
    })),
    ...legacyOrders.map((ord) => ({
      id: ord.id,
      orderId: ord.id,
      shipmentId: null,
      shipmentSeq: 1,
      shipmentType: 'MAIN',
      rmaNumber: ord.rmaNumber,
      trackingNumber: ord.trackingNumber,
      courierName: ord.courierName,
      koliCount: ord.koliCount,
      status: ord.status,
      isPendingQc: !ord.qcHandoverAt && ord.status === 'RECEIVED',
      handoverAt: ord.handoverAt,
      qcHandoverAt: ord.qcHandoverAt,
      handoverManifest: ord.handoverManifest,
    })),
  ];

  return <InboundClientView initialReceivedOrders={receivedEntries} />;
}
