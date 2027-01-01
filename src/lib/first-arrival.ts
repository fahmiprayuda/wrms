import type { Prisma, ReturnOrder } from '@prisma/client';

/** Kedatangan pertama sebuah RMA, dari data yang dulu dicatat di RMA-nya. Dipakai RMA yang belum punya baris kedatangan. */
export function firstArrivalOf(order: ReturnOrder): Prisma.ReturnShipmentUncheckedCreateInput {
    return {
        returnOrderId: order.id,
        trackingNumber: order.trackingNumber,
        courierName: order.courierName,
        koliCount: order.koliCount,
        handoverAt: order.handoverAt ?? order.receivedAt,
        handoverManifestId: order.handoverManifestId,
        receivedById: order.receivedById,
        qcHandoverAt: order.qcHandoverAt,
        qcHandoverManifestId: order.qcHandoverManifestId,
        qcReceivedAt: order.qcReceivedAt,
        qcReceivedById: order.qcReceivedById,
        qcReceiveMethod: order.qcReceiveMethod,
        qcReceiveManualReason: order.qcReceiveManualReason,
        weightKg: order.weightKg,
        warehouseHandoverAt: order.warehouseHandoverAt,
        warehouseHandoverById: order.warehouseHandoverById,
        warehouseHandoverManifestId: order.warehouseHandoverManifestId,
        warehouseReceivedAt: order.warehouseReceivedAt,
        warehouseReceivedById: order.warehouseReceivedById,
        scValidationStatus: order.scValidationStatus,
        scActualWeightKg: order.scActualWeightKg,
        scActualQty: order.scActualQty,
        scDiscrepancyNotes: order.scDiscrepancyNotes,
        scNotes: order.scNotes,
        scValidatedAt: order.scValidatedAt,
        scValidatedById: order.scValidatedById,
        scResolvedAt: order.scResolvedAt,
        scResolvedById: order.scResolvedById,
    };
}
