import { prisma } from '@/lib/prisma';
import type { Prisma, BinType } from '@prisma/client';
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

  const order = item.returnOrder;

  // 2. Validasi transisi State Machine: GRADED -> DISPOSITION_PENDING -> SETTLED
  let currentStatus = order.status as RmaStatus;

  if (currentStatus === RmaStatus.GRADED) {
    RmaStateMachine.validateTransition(currentStatus, RmaStatus.DISPOSITION_PENDING);
    currentStatus = RmaStatus.DISPOSITION_PENDING;
  }

  RmaStateMachine.validateTransition(currentStatus, RmaStatus.SETTLED);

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

  // 3b. Validasi: disposisi ship-out WAJIB ke bin OUTBOUND_STAGING
  const shipOut = isShipOutDisposition(validated.actionType);
  if (shipOut && destBin.binType !== 'OUTBOUND_STAGING') {
    throw new Error(
      `Disposisi "${validated.actionType}" wajib dialokasikan ke bin bertipe OUTBOUND_STAGING, bukan "${destBin.binType}".`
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
      packingStatus: shipOut ? 'PENDING_PACKING' : undefined,
    },
  });

  // 8. Update status ReturnOrder menjadi SETTLED
  await tx.returnOrder.update({
    where: { id: order.id },
    data: {
      status: RmaStatus.SETTLED,
    },
  });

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
        rmaStatus: RmaStatus.SETTLED,
        actionType: validated.actionType,
        binId: destBin.id,
        binCode: destBin.code,
        merchantDispatchTrackingNumber: validated.merchantDispatchTrackingNumber || null,
        packingStatus: shipOut ? 'PENDING_PACKING' : null,
      },
      performedById,
    },
  });

  return {
    dispositionAction,
    updatedItem,
    rmaNumber: order.rmaNumber,
    destinationBinCode: destBin.code,
  };
}

/**
 * Cari 1 bin yang masih available (currentOccupancy < capacity) untuk binType tertentu.
 * Dipakai untuk auto-pick bin OUTBOUND_STAGING saat QC selesai (Issue #23, ADR-014).
 *
 * Prisma tidak bisa compare 2 kolom (currentOccupancy < capacity) langsung di `where`,
 * jadi dipakai pola fetch-then-filter-in-JS (konsisten dengan gaya service lain di project ini).
 */
export async function findAvailableBinByType(tx: Prisma.TransactionClient, binType: BinType) {
  const bins = await tx.inventoryBin.findMany({
    where: { binType },
    orderBy: { code: 'asc' },
  });
  return bins.find((b) => b.currentOccupancy < b.capacity) || null;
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
