/** Kapan sebuah RMA boleh SETTLED (Issue #55). */
import type { Prisma } from '@prisma/client';
import { isShipOutDisposition } from '@/constants/rma';
import { packageCaseStatus } from '@/lib/investigation';
import { RmaStateMachine } from '@/services/rma-service';
import type { RmaStatus } from '@/types/domain';

export interface SettlementItem {
  packingStatus: string;
  /** Terisi bila barangnya sudah diwakili barang hasil QC ulang (Issue #139). */
  mergedIntoId?: string | null;
  currentBinId: string | null;
  outboundReleasedAt: Date | null;
  /** Disposisi terbaru. */
  dispositionActions: { actionType: string; executedAt: Date }[];
  inspectionRecords?: { inspectedAt: Date }[];
  investigations?: { status: string }[];
  /** Tiket QC ulang terakhir dari sebelum Issue #113: barangnya disimpan kembali lewat tiket, tanpa disposisi baru. */
  instructions?: { closedAt: Date | null }[];
}

/** Barang selesai: sudah keluar gudang, tersimpan lewat Stock Control, disatukan dengan barang lain, atau dinyatakan hilang. */
export function isItemFinished(item: SettlementItem): boolean {
  if (item.outboundReleasedAt || item.mergedIntoId) return true;
  if (item.investigations?.some((i) => i.status === 'CLOSED_LOST')) return true;
  if (item.packingStatus !== 'NOT_APPLICABLE' || !item.currentBinId) return false;
  const action = item.dispositionActions[0];
  if (!action || isShipOutDisposition(action.actionType)) return false;
  // Dinilai lagi setelah disimpan (paket susulan): menunggu disimpan ulang walaupun masih tercatat di rak lama.
  const inspectedAt = item.inspectionRecords?.[0]?.inspectedAt;
  const reQcStoredAt = item.instructions?.[0]?.closedAt;
  return !inspectedAt || inspectedAt <= action.executedAt || (!!reQcStoredAt && inspectedAt <= reQcStoredAt);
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
      shipments: {
        orderBy: [{ shipmentSeq: 'asc' }, { reQcSeq: 'asc' }],
        select: { id: true, shipmentType: true, investigations: { select: { status: true } } },
      },
      returnItems: {
        select: {
          arrivalId: true,
          previousItemId: true,
          mergedIntoId: true,
          currentGrade: true,
          packingStatus: true,
          currentBinId: true,
          outboundReleasedAt: true,
          dispositionActions: {
            orderBy: { executedAt: 'desc' },
            take: 1,
            select: { actionType: true, executedAt: true },
          },
          inspectionRecords: { orderBy: { inspectedAt: 'desc' }, take: 1, select: { inspectedAt: true } },
          investigations: { select: { status: true } },
          instructions: {
            where: { type: 'RE_QC', status: 'DONE', reQcReturnManifestId: { not: null } },
            orderBy: { closedAt: 'desc' },
            take: 1,
            select: { closedAt: true },
          },
        },
      },
    },
  });
  if (!order || order.needsReQc) return false;
  const isLost = (item: (typeof order.returnItems)[number] | null) => packageCaseStatus(item, order.shipments) === 'CLOSED_LOST';
  // RMA di luar Master Data yang hilang sebelum datanya dilengkapi tidak punya baris barang (Issue #85).
  const allLost = order.returnItems.length > 0 ? order.returnItems.every(isLost) : isLost(null);
  if (!RmaStateMachine.canSettle(order.status as RmaStatus, allLost)) return false;
  if (!allLost && !order.returnItems.every((item) => isItemFinished(item) || isLost(item))) return false;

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
