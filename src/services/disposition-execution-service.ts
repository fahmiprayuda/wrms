import { isAlreadyStored, settleOrderIfComplete } from '@/lib/order-settlement';
import { prisma } from '@/lib/prisma';
import type { BinType, Prisma } from '@prisma/client';
import { RmaStatus, DispositionType } from '@/types/domain';
import { binProblem } from '@/lib/putaway';
import { RmaStateMachine } from '@/services/rma-service';
import { isShipOutDisposition } from '@/constants/rma';
import type { CreateDispositionInput } from '@/lib/validators/schemas';
import { recordStayStorageWithinTx } from '@/services/stock-control-service';

/**
 * Logic inti eksekusi disposisi untuk satu barang, dipanggil dari dalam transaksi
 * PutawayService (ADR-007, Issue #67).
 *
 * `tx` adalah Prisma transaction client (bukan `prisma` langsung) — WAJIB dipanggil
 * di dalam `prisma.$transaction(async (tx) => { ... })` milik si caller.
 */
export async function executeDispositionWithinTx(
  tx: Prisma.TransactionClient,
  validated: CreateDispositionInput,
  performedById: string
) {
  // 1. Ambil item, order induk, dan bin saat ini
  const item = await tx.returnItem.findUnique({
    where: { id: validated.returnItemId },
    include: {
      returnOrder: true,
      currentBin: true,
      dispositionActions: { orderBy: { executedAt: 'desc' }, take: 1 },
      inspectionRecords: { orderBy: { inspectedAt: 'desc' }, take: 1 },
    },
  });

  if (!item) {
    throw new Error(`Barang retur dengan ID "${validated.returnItemId}" tidak ditemukan.`);
  }

  if (!item.currentGrade) {
    throw new Error(
      `Barang "${item.sku}" belum memiliki Grade QC. Selesaikan inspeksi QC terlebih dahulu.`
    );
  }

  // Disposisi ship-out (Return to Merchant / Customer) diputuskan di QC lewat Action hasil QC,
  // lalu diproses lewat jalur QC -> Packer. Stock Control TIDAK mengeksekusi disposisi ship-out.
  if (isShipOutDisposition(validated.actionType)) {
    throw new Error(
      `Disposisi "${validated.actionType}" adalah ship-out dan diputuskan di QC (Action hasil QC), ` +
      `bukan di Stock Control. Barang diproses lewat jalur QC → Packer.`
    );
  }

  if (item.packingStatus !== 'NOT_APPLICABLE') {
    throw new Error(
      `Barang "${item.sku}" sudah diputuskan ship-out di QC (status packing "${item.packingStatus}"). ` +
      `Tidak bisa diproses lewat Stock Control.`
    );
  }

  if (isAlreadyStored(item)) {
    throw new Error(`Barang "${item.sku}" sudah disimpan. Perlu hasil QC baru untuk mengubah disposisinya.`);
  }

  const order = item.returnOrder;

  // 2. Validasi transisi State Machine: GRADED -> DISPOSITION_PENDING -> SETTLED
  let currentStatus = order.status as RmaStatus;

  if (currentStatus === RmaStatus.GRADED) {
    RmaStateMachine.validateTransition(currentStatus, RmaStatus.DISPOSITION_PENDING);
    currentStatus = RmaStatus.DISPOSITION_PENDING;
  }

  if (currentStatus !== RmaStatus.DISPOSITION_PENDING) {
    RmaStateMachine.validateTransition(currentStatus, RmaStatus.DISPOSITION_PENDING);
  }

  // 3. Validasi Destination Bin
  const destBin = await tx.inventoryBin.findUnique({
    where: { id: validated.destinationBinId },
  });

  if (!destBin) {
    throw new Error(`Bin tujuan dengan ID "${validated.destinationBinId}" tidak ditemukan.`);
  }
  const problem = binProblem(destBin);
  if (problem) throw new Error(problem);

  // 4. Pindahkan isi bin
  if (item.currentBinId !== destBin.id) {
    await tx.inventoryBin.update({
      where: { id: destBin.id },
      data: { currentOccupancy: { increment: item.quantity } },
    });
    if (item.currentBinId) await releaseBinWithinTx(tx, item.currentBinId, item.quantity);
  }

  // 5. Catat DispositionAction
  const dispositionAction = await tx.dispositionAction.create({
    data: {
      returnItemId: item.id,
      actionType: validated.actionType as DispositionType,
      performedById,
      destinationBinId: destBin.id,
      merchantDispatchTrackingNumber: validated.merchantDispatchTrackingNumber || null,
      notes: validated.notes || '',
    },
    include: {
      destinationBin: true,
      performedBy: { select: { name: true, email: true } },
    },
  });

  // 6. Update currentBinId pada ReturnItem
  const updatedItem = await tx.returnItem.update({
    where: { id: item.id },
    data: {
      currentBinId: destBin.id,
    },
  });

  await recordStayStorageWithinTx(tx, item.id, destBin);

  // 7. RMA baru SETTLED bila semua barangnya selesai (Issue #55)
  await tx.returnOrder.update({
    where: { id: order.id },
    data: { status: RmaStatus.DISPOSITION_PENDING },
  });
  const settled = await settleOrderIfComplete(tx, order.id, performedById, 'Semua barang selesai diproses');
  const orderStatus = settled ? RmaStatus.SETTLED : RmaStatus.DISPOSITION_PENDING;

  // 8. Catat AuditLog
  await tx.auditLog.create({
    data: {
      entityType: 'ReturnItem',
      entityId: item.id,
      action: 'DISPOSITION_EXECUTED',
      previousState: {
        rmaStatus: order.status,
        binId: item.currentBinId,
        binCode: item.currentBin?.code ?? null,
      },
      newState: {
        rmaStatus: orderStatus,
        actionType: validated.actionType,
        binId: destBin.id,
        binCode: destBin.code,
        merchantDispatchTrackingNumber: validated.merchantDispatchTrackingNumber || null,
      },
      performedById,
    },
  });

  return {
    dispositionAction,
    updatedItem,
    rmaNumber: order.rmaNumber,
    destinationBinCode: destBin.code,
    orderStatus,
  };
}

/** Masukkan `quantity` unit ke bin pertama bertipe `binType`. Return bin-nya, atau null bila tipe itu belum punya bin. */
export async function occupyBinOfTypeWithinTx(tx: Prisma.TransactionClient, binType: BinType, quantity: number) {
  const bin = await tx.inventoryBin.findFirst({ where: { binType }, orderBy: { code: 'asc' } });
  if (!bin) return null;
  return await tx.inventoryBin.update({
    where: { id: bin.id },
    data: { currentOccupancy: { increment: quantity } },
  });
}

/**
 * Lepaskan `quantity` unit dari occupancy sebuah bin (barang keluar dari bin).
 * Tidak pernah membuat occupancy negatif.
 */
export async function releaseBinWithinTx(
  tx: Prisma.TransactionClient,
  binId: string,
  quantity: number
) {
  const released = await tx.inventoryBin.updateMany({
    where: { id: binId, currentOccupancy: { gte: quantity } },
    data: { currentOccupancy: { decrement: quantity } },
  });
  if (released.count === 0) {
    await tx.inventoryBin.updateMany({
      where: { id: binId },
      data: { currentOccupancy: 0 },
    });
  }
}

export class DispositionExecutionService {
  /**
   * Ambil daftar RMA/Item yang sudah di-grade (GRADED / DISPOSITION_PENDING / SETTLED)
   */
  static async getDispositionQueue(params?: {
    search?: string;
    tradeType?: string;
    status?: string;
  }) {
    const where: Record<string, unknown> = {
      status: {
        in: [RmaStatus.GRADED, RmaStatus.DISPOSITION_PENDING, RmaStatus.SETTLED],
      },
    };

    if (params?.tradeType && params.tradeType !== 'ALL') {
      where.tradeType = params.tradeType;
    }

    if (params?.status && params.status !== 'ALL') {
      where.status = params.status;
    }

    if (params?.search) {
      const q = params.search.trim();
      where.OR = [
        { rmaNumber: { contains: q, mode: 'insensitive' } },
        { trackingNumber: { contains: q, mode: 'insensitive' } },
        { returnItems: { some: { sku: { contains: q, mode: 'insensitive' } } } },
        { returnItems: { some: { productName: { contains: q, mode: 'insensitive' } } } },
      ];
    }

    return await prisma.returnOrder.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }],
      include: {
        returnItems: {
          include: {
            currentBin: true,
            inspectionRecords: {
              orderBy: { inspectedAt: 'desc' },
              take: 1,
              include: {
                inspector: { select: { name: true, email: true } },
              },
            },
            dispositionActions: {
              orderBy: { executedAt: 'desc' },
              take: 1,
              include: {
                destinationBin: true,
                performedBy: { select: { name: true, email: true } },
              },
            },
          },
        },
      },
    });
  }
}
