/** Kapan sebuah RMA boleh SETTLED (Issue #55). */
import type { Prisma } from '@prisma/client';
import { isShipOutDisposition } from '@/constants/rma';

export interface SettlementItem {
  packingStatus: string;
  currentBinId: string | null;
  outboundReleasedAt: Date | null;
  /** Disposisi terbaru. */
  dispositionActions: { actionType: string; executedAt: Date }[];
  inspectionRecords?: { inspectedAt: Date }[];
  investigations?: { status: string }[];
}

/** Barang selesai: sudah keluar gudang, tersimpan lewat Stock Control, atau dinyatakan hilang. */
export function isItemFinished(item: SettlementItem): boolean {
  if (item.outboundReleasedAt) return true;
  if (item.investigations?.some((i) => i.status === 'CLOSED_LOST')) return true;
  if (item.packingStatus !== 'NOT_APPLICABLE' || !item.currentBinId) return false;
  const action = item.dispositionActions[0];
  return !!action && !isShipOutDisposition(action.actionType);
}

/** Sudah disimpan dan belum ada hasil QC yang lebih baru, jadi tidak boleh didisposisi ulang. */
export function isAlreadyStored(item: SettlementItem): boolean {
  const action = item.dispositionActions[0];
  if (!action || !isItemFinished(item)) return false;
  const inspection = item.inspectionRecords?.[0];
  return !inspection || inspection.inspectedAt <= action.executedAt;
}

/** Set RMA menjadi SETTLED hanya bila semua barang selesai dan tidak ada QC ulang berjalan. */
export async function settleOrderIfComplete(
  tx: Prisma.TransactionClient,
  orderId: string,
  userId: string,
  reason: string
): Promise<boolean> {
  const order = await tx.returnOrder.findUnique({
    where: { id: orderId },
    select: {
      status: true,
      needsReQc: true,
      returnItems: {
        select: {
          packingStatus: true,
          currentBinId: true,
          outboundReleasedAt: true,
          dispositionActions: {
            orderBy: { executedAt: 'desc' },
            take: 1,
            select: { actionType: true, executedAt: true },
          },
          investigations: { select: { status: true } },
        },
      },
    },
  });
  if (!order || order.needsReQc) return false;
  if (order.status !== 'GRADED' && order.status !== 'DISPOSITION_PENDING') return false;
  if (!order.returnItems.every(isItemFinished)) return false;

  const openReQc = await tx.rlInstruction.count({
    where: { type: 'RE_QC', activeKey: { not: null }, returnItem: { returnOrderId: orderId } },
  });
  if (openReQc > 0) return false;

  await tx.returnOrder.update({ where: { id: orderId }, data: { status: 'SETTLED' } });
  await tx.auditLog.create({
    data: {
      entityType: 'ReturnOrder',
      entityId: orderId,
      action: 'STATUS_CHANGE',
      previousState: { rmaStatus: order.status },
      newState: { rmaStatus: 'SETTLED', reason },
      performedById: userId,
    },
  });
  return true;
}
