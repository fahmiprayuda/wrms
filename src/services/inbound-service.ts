import type { ReturnOrder } from '@prisma/client';
import { lockSequence } from '@/lib/sequence-lock';
import { lockOrders } from '@/lib/row-lock';
import { releaseInboundStagingWithinTx } from '@/services/storage-service';
import { startOfWibDay, wibDateStamp } from '@/lib/wib';
import { prisma } from '@/lib/prisma';
import { RmaStatus, ItemOwnership } from '@/types/domain';
import { RmaStateMachine } from '@/services/rma-service';
import { generateRmaNumber } from '@/constants/rma';
import { z } from 'zod';

export const createInboundPayloadSchema = z.object({
  trackingNumber: z.string().min(1, 'Nomor resi wajib diisi.').trim(),
  courierName: z.string().min(1, 'Nama ekspedisi wajib diisi.').trim(),
  senderName: z.string().min(1, 'Nama pengirim wajib diisi.').trim(),
  senderContact: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  // Item details
  sku: z.string().min(1, 'SKU barang wajib diisi.').trim(),
  productName: z.string().min(1, 'Nama produk wajib diisi.').trim(),
  quantity: z.number().int().min(1).default(1),
  ownershipType: z.enum(['FIRST_PARTY', 'MERCHANT', 'FBB']),
  merchantName: z.string().optional().nullable(),
  conditionNotes: z.string().optional().default(''),
  stagingBinId: z.string().optional().nullable(),
}).refine(
  (data) => {
    if (data.ownershipType !== 'FIRST_PARTY') {
      return !!data.merchantName && data.merchantName.trim().length > 0;
    }
    return true;
  },
  {
    message: 'Nama merchant wajib diisi untuk barang 3P (Merchant) dan FBB (Konsinyasi).',
    path: ['merchantName'],
  }
);

export type CreateInboundPayload = z.infer<typeof createInboundPayloadSchema>;

/**
 * Deteksi kurir otomatis berdasarkan format / awalan nomor resi
 */
export function detectCourierFromAwb(awb: string): string {
  const cleanAwb = awb.trim().toUpperCase();
  if (cleanAwb.startsWith('INX')) return 'Internal Express (INX)';
  if (cleanAwb.startsWith('JNE') || /^\d{15,16}$/.test(cleanAwb)) return 'JNE Express';
  if (cleanAwb.startsWith('00') && cleanAwb.length === 12) return 'SiCepat';
  if (cleanAwb.startsWith('JT') || cleanAwb.startsWith('JP') || cleanAwb.startsWith('JX')) return 'J&T Express';
  if (cleanAwb.startsWith('1000') || cleanAwb.startsWith('ANT')) return 'Anteraja';
  return 'Lainnya / Manual';
}

export class InboundService {
  /**
   * Registrasi paket retur baru dengan jaminan ACID Transaction (ADR-003)
   */
  static async createInbound(data: CreateInboundPayload, receivedById: string) {
    const validated = createInboundPayloadSchema.parse(data);

    return await prisma.$transaction(async (tx) => {
      // 1. Generate RMA Number secara sequential
      const todayStart = startOfWibDay();
      await lockSequence(tx, 'RMA');
      const todayCount = await tx.returnOrder.count({
        where: {
          createdAt: { gte: todayStart },
        },
      });
      const rmaNumber = generateRmaNumber(todayCount + 1);

      // 2. Buat ReturnOrder induk
      const returnOrder = await tx.returnOrder.create({
        data: {
          rmaNumber,
          trackingNumber: validated.trackingNumber,
          courierName: validated.courierName,
          senderName: validated.senderName,
          senderContact: validated.senderContact || '',
          notes: validated.notes || '',
          status: RmaStatus.RECEIVED,
          receivedById,
        },
      });

      // 3. Buat ReturnItem terkait
      const returnItem = await tx.returnItem.create({
        data: {
          returnOrderId: returnOrder.id,
          sku: validated.sku,
          productName: validated.productName,
          quantity: validated.quantity,
          ownershipType: validated.ownershipType as ItemOwnership,
          merchantName: validated.ownershipType === 'FIRST_PARTY' ? null : validated.merchantName,
          conditionNotes: validated.conditionNotes || '',
          currentBinId: validated.stagingBinId || null,
        },
      });

      // 4. Update kapasitas occupancy bin jika bin dipilih
      if (validated.stagingBinId) {
        await tx.inventoryBin.update({
          where: { id: validated.stagingBinId },
          data: {
            currentOccupancy: {
              increment: validated.quantity,
            },
          },
        });
      }

      // 5. Catat ke AuditLog (Zero-Data-Loss Audit)
      await tx.auditLog.create({
        data: {
          entityType: 'ReturnOrder',
          entityId: returnOrder.id,
          action: 'INBOUND_REGISTERED',
          newState: {
            rmaNumber,
            trackingNumber: validated.trackingNumber,
            itemSku: validated.sku,
            ownershipType: validated.ownershipType,
            quantity: validated.quantity,
            binId: validated.stagingBinId,
          },
          performedById: receivedById,
        },
      });

      return { returnOrder, returnItem };
    });
  }

  /**
   * Transisi status RMA (misal dari RECEIVED ke UNBOXED atau UNDER_INSPECTION)
   */
  static async transitionStatus(orderId: string, targetStatus: RmaStatus, performedById: string) {
    const order = await prisma.returnOrder.findUnique({
      where: { id: orderId },
      include: { returnItems: true },
    });

    if (!order) {
      throw new Error(`Return Order dengan ID "${orderId}" tidak ditemukan.`);
    }

    // Validasi aturan State Machine (ADR-002)
    RmaStateMachine.validateTransition(order.status as RmaStatus, targetStatus);

    return await prisma.$transaction(async (tx) => {
      const updatedOrder = await tx.returnOrder.update({
        where: { id: orderId },
        data: { status: targetStatus },
      });

      await tx.auditLog.create({
        data: {
          entityType: 'ReturnOrder',
          entityId: orderId,
          action: 'STATUS_TRANSITION',
          previousState: { status: order.status },
          newState: { status: targetStatus },
          performedById,
        },
      });

      return updatedOrder;
    });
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
