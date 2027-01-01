/** Bentuk data server yang dipakai client component. Hanya tipe, tidak ikut ke bundle. */
import type { Prisma } from '@prisma/client';
import type { mergeTicketSelect } from '@/lib/re-qc-coverage';
import type { WarehouseHandoverService } from '@/services/warehouse-handover-service';
import type { PutawayService } from '@/services/putaway-service';
import type { QcResultService } from '@/services/qc-result-service';
import type { QcRejectionService } from '@/services/qc-rejection-service';
import type { HandoverService } from '@/services/handover-service';
import type { OutboundHandoverService } from '@/services/outbound-handover-service';

type Row<T extends (...args: never[]) => Promise<readonly unknown[]>> = Awaited<ReturnType<T>>[number];

export type ReadyScOrder = Row<typeof WarehouseHandoverService.getReadyForScHandover>;
export type WarehouseManifestView = Row<typeof WarehouseHandoverService.getWarehouseManifests>;
export type ScChecklistManifest = Row<typeof WarehouseHandoverService.getPendingChecklists>;
export type ScDiscrepancyOrder = Row<typeof WarehouseHandoverService.getScDiscrepancies>;
export type PutawayItem = Row<typeof PutawayService.getQueue>;
export type QcRejectionCase = Row<typeof QcRejectionService.list>;
export type OutboundHoldItem = Row<typeof OutboundHandoverService.getOutboundHolds>;
export type InboundManifestResult = NonNullable<Awaited<ReturnType<typeof HandoverService.createManifest>>>;
type LookupResult = NonNullable<Awaited<ReturnType<typeof HandoverService.lookupCode>>>;
export type LookupFeedback = Partial<Extract<LookupResult, { source: 'OPERATIONAL' }>> & {
  notFound?: boolean;
  query?: string;
  /** Terisi bila AWB yang di-scan membawa beberapa RMA. */
  rmaNumbers?: string[];
};

export type RmaDetailOrder = Prisma.ReturnOrderGetPayload<{
  include: {
    receivedBy: { select: { name: true; email: true; role: true } };
    qcReceivedBy: { select: { name: true } };
    warehouseHandoverBy: { select: { name: true } };
    warehouseReceivedBy: { select: { name: true } };
    warehouseHandoverManifest: { select: { manifestNumber: true; receivedByScName: true } };
    handoverManifest: {
      select: { id: true; manifestNumber: true; logisticsPartner: true; driverName: true; createdAt: true };
    };
    qcHandoverManifest: {
      select: { id: true; manifestNumber: true; createdAt: true; handedOverBy: { select: { name: true } } };
    };
    shipments: {
      include: {
        rlInstruction: { select: { returnItemId: true; reason: true; qcDoneAt: true; reQcSentManifest: { select: { manifestNumber: true } } } };
        mergeTicket: { select: typeof mergeTicketSelect };
        investigations: { select: { status: true } };
        receivedBy: { select: { name: true } };
        qcReceivedBy: { select: { name: true } };
        warehouseHandoverBy: { select: { name: true } };
        warehouseReceivedBy: { select: { name: true } };
        warehouseHandoverManifest: { select: { manifestNumber: true; receivedByScName: true } };
        handoverManifest: { select: { manifestNumber: true; logisticsPartner: true; driverName: true } };
        qcHandoverManifest: { select: { manifestNumber: true; handedOverBy: { select: { name: true } } } };
      };
    };
    returnItems: {
      include: {
        currentBin: true;
        instructions: { select: { reason: true; sentToQcAt: true; createdBy: { select: { name: true } } } };
        inspectionRecords: { include: { inspector: { select: { name: true; email: true } } } };
        dispositionActions: { include: { performedBy: { select: { name: true } }; destinationBin: true } };
      };
    };
  };
}>;

/** Kasus "Ditolak QC" di riwayat RMA, termasuk kasus RMA lain yang seharusnya RMA ini. */
export type RmaRejectionCase = Prisma.QcRejectionGetPayload<{
  include: {
    returnOrder: { select: { rmaNumber: true } };
    qcManifest: { select: { manifestNumber: true } };
    inputBy: { select: { name: true } };
    rejectedBy: { select: { name: true } };
    resolvedBy: { select: { name: true } };
  };
}>;

export type QcResultRecord = Awaited<ReturnType<typeof QcResultService.getResults>>['rows'][number];
