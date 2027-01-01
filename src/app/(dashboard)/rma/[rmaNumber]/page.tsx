import React from 'react';
import Link from 'next/link';
import { ArrowLeft, PackageX } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { mergeTicketSelect } from '@/lib/re-qc-coverage';
import { ACTIVE_INSTRUCTION_STATUSES } from '@/lib/rl-instruction';
import { InventoryService } from '@/services/inventory-service';
import { RmaDetailClientView } from '@/components/rma/rma-detail-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const dynamic = 'force-dynamic';

async function RmaDetailPage({
  params,
}: {
  params: Promise<{ rmaNumber: string }>;
}) {
  const { rmaNumber } = await params;
  const decodedRma = decodeURIComponent(rmaNumber);

  const order = await prisma.returnOrder.findFirst({
    where: {
      rmaNumber: { equals: decodedRma, mode: 'insensitive' },
    },
    include: {
      receivedBy: { select: { name: true, email: true, role: true } },
      qcReceivedBy: { select: { name: true } },
      warehouseHandoverBy: { select: { name: true } },
      warehouseReceivedBy: { select: { name: true } },
      warehouseHandoverManifest: {
        select: {
          manifestNumber: true,
          receivedByScName: true,
        },
      },
      handoverManifest: {
        select: {
          id: true,
          manifestNumber: true,
          logisticsPartner: true,
          driverName: true,
          createdAt: true,
        },
      },
      qcHandoverManifest: {
        select: {
          id: true,
          manifestNumber: true,
          createdAt: true,
          handedOverBy: { select: { name: true } },
        },
      },
      shipments: {
        orderBy: [{ shipmentSeq: 'asc' }, { reQcSeq: 'asc' }],
        include: {
          rlInstruction: {
            select: { returnItemId: true, reason: true, qcDoneAt: true, reQcSentManifest: { select: { manifestNumber: true } } },
          },
          mergeTicket: { select: mergeTicketSelect },
          investigations: { select: { status: true } },
          receivedBy: { select: { name: true } },
          qcReceivedBy: { select: { name: true } },
          warehouseHandoverBy: { select: { name: true } },
          warehouseReceivedBy: { select: { name: true } },
          warehouseHandoverManifest: {
            select: {
              manifestNumber: true,
              receivedByScName: true,
            },
          },
          handoverManifest: {
            select: {
              manifestNumber: true,
              logisticsPartner: true,
              driverName: true,
            },
          },
          qcHandoverManifest: {
            select: {
              manifestNumber: true,
              handedOverBy: { select: { name: true } },
            },
          },
        },
      },
      returnItems: {
        orderBy: { createdAt: 'asc' },
        include: {
          currentBin: true,
          instructions: {
            where: { type: 'RE_QC', status: { in: ACTIVE_INSTRUCTION_STATUSES } },
            select: { reason: true, sentToQcAt: true, createdBy: { select: { name: true } } },
          },
          inspectionRecords: {
            orderBy: { inspectedAt: 'desc' },
            include: {
              inspector: { select: { name: true, email: true } },
            },
          },
          dispositionActions: {
            orderBy: { executedAt: 'desc' },
            include: {
              performedBy: { select: { name: true } },
              destinationBin: true,
            },
          },
        },
      },
    },
  });

  if (!order) {
    return (
      <div className="max-w-xl mx-auto mt-12 p-8 rounded-lg bg-white border border-slate-200 shadow-2xs text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
          <PackageX className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-slate-900">RMA Tidak Ditemukan di WRMS</h1>
          <p className="text-xs text-slate-500">
            Kode RMA <span className="font-mono font-semibold text-slate-700">{decodedRma}</span> belum pernah diterima atau dicatat di gudang WRMS.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0A66C2] text-white text-xs font-semibold hover:bg-[#084e96] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Dashboard</span>
        </Link>
      </div>
    );
  }

  const itemIds = order.returnItems.map((it) => it.id);
  const auditLogs = await prisma.auditLog.findMany({
    where: {
      OR: [
        { entityType: 'ReturnOrder', entityId: order.id },
        { entityType: 'ReturnShipment', entityId: { in: order.shipments.map((s) => s.id) } },
        ...(itemIds.length > 0
          ? [{ entityType: 'ReturnItem', entityId: { in: itemIds } }]
          : []),
      ],
    },
    orderBy: { performedAt: 'desc' },
    include: {
      performedBy: { select: { name: true, role: true } },
    },
  });

  const person = { select: { name: true } } as const;
  const rejections = await prisma.qcRejection.findMany({
    where: { OR: [{ returnOrderId: order.id }, { correctRmaNumber: { equals: order.rmaNumber, mode: 'insensitive' } }] },
    orderBy: { rejectedAt: 'asc' },
    include: {
      returnOrder: { select: { rmaNumber: true } },
      qcManifest: { select: { manifestNumber: true } },
      inputBy: person,
      rejectedBy: person,
      resolvedBy: person,
    },
  });

  const positions = await InventoryService.getOrderPositions(order.id);

  return <RmaDetailClientView order={order} positions={positions} auditLogs={auditLogs} rejections={rejections} />;
}

export default withPageAccess('/rma', RmaDetailPage);
