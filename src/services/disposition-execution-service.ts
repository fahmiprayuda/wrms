import { isAlreadyStored, settleOrderIfComplete } from '@/lib/order-settlement';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { RmaStatus, DispositionType } from '@/types/domain';
import { RmaStateMachine } from '@/services/rma-service';
import { isShipOutDisposition } from '@/constants/rma';
import {
  createDispositionSchema,
  type CreateDispositionInput,
} from '@/lib/validators/schemas';

/**
 * Logic inti eksekusi disposisi, diekstrak dari executeDisposition supaya bisa
 * dipanggil dari DALAM transaksi lain (mis. WarehouseHandoverService.recordScValidationAndPutaway),
 * karena Prisma tidak mendukung nested $transaction (ADR-007, Issue #21).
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

  // 3. Validasi Destination Bin & Kapasitasnya
  const destBin = await tx.inventoryBin.findUnique({
    where: { id: validated.destinationBinId },
  });

  if (!destBin) {
    throw new Error(`Bin tujuan dengan ID "${validated.destinationBinId}" tidak ditemukan.`);
  }

  if (destBin.currentOccupancy + item.quantity > destBin.capacity) {
    throw new Error(
      `Kapasitas bin "${destBin.code}" penuh (${destBin.currentOccupancy}/${destBin.capacity}). ` +
      `Tidak cukup untuk menampung ${item.quantity} unit.`
    );
  }

  // 4. Update occupancy bin lama (jika ada dan berbeda dari bin tujuan)
  if (item.currentBinId && item.currentBinId !== destBin.id && item.currentBin) {
    const nextOccupancy = Math.max(0, item.currentBin.currentOccupancy - item.quantity);
    await tx.inventoryBin.update({
      where: { id: item.currentBinId },
      data: { currentOccupancy: nextOccupancy },
    });
  }

  // 5. Increment occupancy bin tujuan (jika berpindah bin)
  if (item.currentBinId !== destBin.id) {
    await tx.inventoryBin.update({
      where: { id: destBin.id },
      data: {
        currentOccupancy: {
          increment: item.quantity,
        },
      },
    });
  }

  // 6. Catat DispositionAction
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

  // 7. Update currentBinId pada ReturnItem
  const updatedItem = await tx.returnItem.update({
    where: { id: item.id },
    data: {
      currentBinId: destBin.id,
    },
  });

  // 8. RMA baru SETTLED bila semua barangnya selesai (Issue #55)
  await tx.returnOrder.update({
    where: { id: order.id },
    data: { status: RmaStatus.DISPOSITION_PENDING },
  });
  const settled = await settleOrderIfComplete(tx, order.id, performedById, 'Semua barang selesai diproses');
  const orderStatus = settled ? RmaStatus.SETTLED : RmaStatus.DISPOSITION_PENDING;

  // 9. Catat AuditLog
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

/**
 * Reservasi kapasitas 1 bin bertipe `binType` untuk `quantity` unit secara ATOMIK.
 *
 * Cek kapasitas dilakukan di dalam klausa WHERE pada UPDATE (bukan baca-lalu-tulis di JS),
 * jadi dua request bersamaan tidak bisa sama-sama lolos dan melebihi kapasitas.
 * Return bin yang berhasil direservasi, atau null kalau tidak ada bin yang cukup.
 */
export async function reserveBinCapacityWithinTx(
  tx: Prisma.TransactionClient,
  binType: string,
  quantity: number
) {
  const candidates = await tx.inventoryBin.findMany({
    where: { binType: binType as never },
    orderBy: { code: 'asc' },
  });

  for (const bin of candidates) {
    if (bin.currentOccupancy + quantity > bin.capacity) continue;

    const reserved = await tx.inventoryBin.updateMany({
      where: { id: bin.id, currentOccupancy: { lte: bin.capacity - quantity } },
      data: { currentOccupancy: { increment: quantity } },
    });
    if (reserved.count === 1) return bin;
  }

  return null;
}

/**
 * Lepaskan `quantity` unit dari occupancy sebuah bin (barang keluar dari bin).
 * Tidak pernah membuat occupancy negatif.
 */
export async function releaseBinCapacityWithinTx(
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
   * Eksekusi Disposisi Akhir & Pemindahan Bin Gudang dengan ACID Transaction (ADR-003)
   *
   * Transisi State Machine (ADR-002):
   * GRADED -> DISPOSITION_PENDING -> SETTLED
   *
   * Method ini sekarang tipis: validasi input lalu delegasikan ke
   * executeDispositionWithinTx di dalam transaksi barunya sendiri (Issue #21, ADR-007).
   */
  static async executeDisposition(
    input: CreateDispositionInput,
    performedById: string
  ) {
    const validated = createDispositionSchema.parse(input);
    return await prisma.$transaction(async (tx) => {
      return await executeDispositionWithinTx(tx, validated, performedById);
    });
  }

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
