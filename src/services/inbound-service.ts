import type { ReturnOrder } from '@prisma/client';
import { lockSequence } from '@/lib/sequence-lock';
import { lockOrders } from '@/lib/row-lock';
import { releaseInboundStagingWithinTx } from '@/services/storage-service';
import { startOfWibDay, wibDateStamp } from '@/lib/wib';
import { isAwaitingQcHandover, isLegacyAwaitingQcHandover } from '@/lib/inbound-status';
import { prisma } from '@/lib/prisma';
import { RmaStatus } from '@/types/domain';
import { RmaStateMachine } from '@/services/rma-service';
import { z } from 'zod';

export class InboundService {
  /** Paket yang masih di Inbound dan bisa diserahkan ke QC, termasuk yang ditolak QC dan perlu dicari. */
  static async getAwaitingQcHandover(): Promise<{ handoverAt: Date | null; rejectedAt: Date | null }[]> {
    const [shipments, legacyOrders] = await Promise.all([
      prisma.returnShipment.findMany({
        where: { shipmentType: { not: 'RE_QC' }, qcHandoverAt: null },
        select: {
          handoverAt: true,
          qcHandoverAt: true,
          qcRejections: { where: { status: 'OPEN' }, select: { arrivedShipmentId: true, rejectedAt: true } },
        },
      }),
      prisma.returnOrder.findMany({
        where: { isHandoverComplete: true, shipments: { none: {} }, qcHandoverAt: null },
        select: { handoverAt: true, qcHandoverAt: true, status: true },
      }),
    ]);
    return [
      ...shipments
        .filter(isAwaitingQcHandover)
        .map((s) => ({ handoverAt: s.handoverAt, rejectedAt: s.qcRejections[0]?.rejectedAt ?? null })),
      ...legacyOrders.filter(isLegacyAwaitingQcHandover).map((o) => ({ handoverAt: o.handoverAt, rejectedAt: null })),
    ];
  }

  /**
   * Handover paket yang sudah diterima fisik dari Inbound ke Tim QC
   * Mendukung handover berdasarkan shipmentIds (termasuk paket susulan) maupun orderIds (legacy).
   */
  static async handoverToQc(
    orderIds: string[],
    performedById: string,
    receivedByQcId: string,
    shipmentIds?: string[]
  ) {
    const hasShipments = Array.isArray(shipmentIds) && shipmentIds.length > 0;
    const hasOrders = Array.isArray(orderIds) && orderIds.length > 0;
    if (!hasShipments && !hasOrders) {
      throw new Error('Pilih minimal 1 paket RMA untuk diserahkan ke tim QC.');
    }

    return await prisma.$transaction(async (tx) => {
      const receiver = await tx.user.findUnique({ where: { id: receivedByQcId } });
      if (!receiver?.isActive || receiver.role !== 'QC_INSPECTOR') {
        throw new Error('Penerima harus petugas QC yang aktif.');
      }

      const handoverTime = new Date();
      const dateStr = wibDateStamp(handoverTime);
      const todayStart = startOfWibDay(handoverTime);

      await lockSequence(tx, 'QC-MNF');
      const countToday = await tx.qcHandoverManifest.count({
        where: { createdAt: { gte: todayStart } },
      });
      const manifestNumber = `QC-MNF-${dateStr}-${String(countToday + 1).padStart(4, '0')}`;

      const updatedOrders: ReturnOrder[] = [];

      if (hasShipments) {
        const targets = await tx.returnShipment.findMany({
          where: { id: { in: shipmentIds } },
          select: { returnOrderId: true },
        });
        if (targets.length > 0) await lockOrders(tx, targets.map((t) => t.returnOrderId));

        const shipments = await tx.returnShipment.findMany({
          where: { id: { in: shipmentIds } },
          include: { returnOrder: true, qcRejections: { where: { status: 'OPEN' }, select: { arrivedShipmentId: true } } },
        });

        if (shipments.length === 0) {
          throw new Error('Data kedatangan paket tidak ditemukan.');
        }

        const totalKoli = shipments.reduce((acc, s) => acc + s.koliCount, 0);
        const totalPackages = shipments.length;

        const qcManifest = await tx.qcHandoverManifest.create({
          data: {
            manifestNumber,
            totalKoli,
            totalPackages,
            handedOverById: performedById,
            receivedByQcId: receiver.id,
            receivedByQcName: receiver.name,
          },
        });

        for (const sh of shipments) {
          if (sh.qcHandoverAt) {
            throw new Error(
              `Paket ${sh.returnOrder.rmaNumber} (#${sh.shipmentSeq}) sudah pernah diserahkan ke tim QC.`
            );
          }
          if (sh.qcRejections.some((r) => r.arrivedShipmentId)) {
            throw new Error(`Paket ${sh.returnOrder.rmaNumber} yang ditolak QC sudah digantikan kedatangan baru.`);
          }

          await tx.returnShipment.update({
            where: { id: sh.id },
            data: {
              qcHandoverAt: handoverTime,
              qcHandoverManifestId: qcManifest.id,
            },
          });

          const order = sh.returnOrder;
          let nextStatus = order.status as RmaStatus;
          if (nextStatus === RmaStatus.RECEIVED) {
            RmaStateMachine.validateTransition(nextStatus, RmaStatus.UNBOXED);
            nextStatus = RmaStatus.UNBOXED;
            RmaStateMachine.validateTransition(nextStatus, RmaStatus.UNDER_INSPECTION);
            nextStatus = RmaStatus.UNDER_INSPECTION;
          }

          const updated = await tx.returnOrder.update({
            where: { id: order.id },
            data: {
              status: nextStatus,
              qcHandoverAt: handoverTime,
              qcHandoverById: performedById,
              qcHandoverManifestId: qcManifest.id,
            },
          });

          await tx.auditLog.create({
            data: {
              entityType: 'ReturnOrder',
              entityId: order.id,
              action: 'HANDOVER_TO_QC',
              previousState: { status: order.status },
              newState: {
                status: nextStatus,
                shipmentSeq: sh.shipmentSeq,
                shipmentType: sh.shipmentType,
                qcHandoverAt: handoverTime.toISOString(),
                qcManifestNumber: manifestNumber,
              },
              performedById,
            },
          });

          updatedOrders.push(updated);
        }

        await releaseInboundStagingWithinTx(
          tx,
          { returnOrderId: { in: shipments.map((s) => s.returnOrderId) } },
          performedById
        );

        const fullManifest = await tx.qcHandoverManifest.findUnique({
          where: { id: qcManifest.id },
          include: {
            returnOrders: true,
            returnShipments: {
              include: {
                returnOrder: { select: { rmaNumber: true } },
              },
            },
            handedOverBy: { select: { name: true, email: true } },
          },
        });

        return { updatedOrders, qcManifest: fullManifest };
      }

      // Legacy fallback via orderIds
      const orders = await tx.returnOrder.findMany({
        where: { id: { in: orderIds } },
      });

      if (orders.length === 0) {
        throw new Error('Data paket RMA tidak ditemukan.');
      }

      const totalKoli = orders.reduce((acc, o) => acc + o.koliCount, 0);
      const totalPackages = orders.length;

      const qcManifest = await tx.qcHandoverManifest.create({
        data: {
          manifestNumber,
          totalKoli,
          totalPackages,
          handedOverById: performedById,
          receivedByQcId: receiver.id,
          receivedByQcName: receiver.name,
        },
      });

      for (const order of orders) {
        if (!order.isHandoverComplete) {
          throw new Error(
            `Paket ${order.rmaNumber} belum selesai serah terima kurir (belum ada manifest).`
          );
        }

        let currentStatus = order.status as RmaStatus;

        if (currentStatus === RmaStatus.RECEIVED) {
          RmaStateMachine.validateTransition(currentStatus, RmaStatus.UNBOXED);
          currentStatus = RmaStatus.UNBOXED;
        }

        RmaStateMachine.validateTransition(currentStatus, RmaStatus.UNDER_INSPECTION);

        const updated = await tx.returnOrder.update({
          where: { id: order.id },
          data: {
            status: RmaStatus.UNDER_INSPECTION,
            qcHandoverAt: handoverTime,
            qcHandoverById: performedById,
            qcHandoverManifestId: qcManifest.id,
          },
        });

        await tx.returnShipment.updateMany({
          where: {
            returnOrderId: order.id,
            qcHandoverAt: null,
          },
          data: {
            qcHandoverAt: handoverTime,
            qcHandoverManifestId: qcManifest.id,
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: 'ReturnOrder',
            entityId: order.id,
            action: 'HANDOVER_TO_QC',
            previousState: { status: order.status },
            newState: {
              status: RmaStatus.UNDER_INSPECTION,
              qcHandoverAt: handoverTime.toISOString(),
              qcManifestNumber: manifestNumber,
            },
            performedById,
          },
        });

        updatedOrders.push(updated);
      }

      await releaseInboundStagingWithinTx(tx, { returnOrderId: { in: orders.map((o) => o.id) } }, performedById);

      const fullManifest = await tx.qcHandoverManifest.findUnique({
        where: { id: qcManifest.id },
        include: {
          returnOrders: true,
          returnShipments: {
            include: {
              returnOrder: { select: { rmaNumber: true } },
            },
          },
          handedOverBy: { select: { name: true, email: true } },
        },
      });

      return { updatedOrders, qcManifest: fullManifest };
    });
  }
}

export const handoverToQcSchema = z
  .object({
    orderIds: z.array(z.string().min(1)).optional().default([]),
    shipmentIds: z.array(z.string().min(1)).optional().default([]),
    receivedByQcId: z.string('Petugas QC penerima wajib dipilih.').min(1, 'Petugas QC penerima wajib dipilih.'),
  })
  .refine(
    (data) => data.orderIds.length > 0 || data.shipmentIds.length > 0,
    { message: 'Pilih minimal 1 paket RMA.', path: ['orderIds'] }
  );
