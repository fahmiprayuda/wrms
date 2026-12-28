import React from 'react';
import { auth } from '@/lib/auth';
import { getPresence } from '@/lib/presence';
import { prisma } from '@/lib/prisma';
import { canResolveRejection } from '@/lib/qc-rejection';
import { QcRejectionService } from '@/services/qc-rejection-service';
import { InboundClientView } from '@/components/inbound/inbound-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Inbound & Serah Terima Kurir — WRMS',
  description: 'Proses serah terima fisik kurir ekspedisi, riwayat manifest, dan handover ke tim QC',
};

async function InboundPage() {
  const [session, rejections, officers, shipments, legacyOrders] = await Promise.all([
    auth(),
    QcRejectionService.list(),
    prisma.user.findMany({
      where: { role: 'QC_INSPECTOR', isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, lastSeenAt: true },
    }),
    prisma.returnShipment.findMany({
      where: { shipmentType: { not: 'RE_QC' } },
      orderBy: [{ handoverAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        returnOrder: {
          select: {
            id: true,
            rmaNumber: true,
            status: true,
          },
        },
        qcRejections: { where: { status: 'OPEN' }, select: { arrivedShipmentId: true } },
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
      // Paket yang ditolak dan sudah digantikan kedatangan baru tinggal menunggu keputusan Lead.
      isPendingQc: !sh.qcHandoverAt && !sh.qcRejections.some((r) => r.arrivedShipmentId),
      isRejected: sh.qcRejections.length > 0,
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

  return (
    <InboundClientView
      initialReceivedOrders={receivedEntries}
      qcOfficers={officers.map((o) => ({ id: o.id, name: o.name, presence: getPresence(o.lastSeenAt).label }))}
      rejections={rejections}
      canResolveRejections={canResolveRejection(session?.user?.role)}
    />
  );
}

export default withPageAccess('/inbound', InboundPage);
