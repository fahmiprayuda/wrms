/** Isi Pending QC Queue, dipakai halaman QC dan Task (Issue #117). Murni, aman di client. */
import { allowsReQc, type InvestigationState } from '@/lib/investigation';
import { isReQcRound, itemOfForm, recordOfForm } from '@/lib/qc-form-name';
import { coveringRound, reQcWait, type CoverageShipment, type ReQcTicketRef } from '@/lib/re-qc-coverage';

type Time = Date | string | null | undefined;

interface QueueShipment extends CoverageShipment {
    qcHandoverAt?: Time;
}

interface QueueItem {
    id: string;
    previousItemId?: string | null;
    currentGrade: string | null;
    /** Urut dari yang terbaru. */
    inspectionRecords?: { shipmentId?: string | null }[];
    investigations?: (InvestigationState & { updatedAt: Date | string })[];
    /** Tiket QC ulang terakhir. */
    instructions?: ReQcTicketRef[];
}

export interface QcQueueOrder<S extends QueueShipment, I extends QueueItem> {
    needsReQc?: boolean;
    qcReceivedAt?: Time;
    shipments?: S[];
    returnItems: I[];
    /** Kedatangan lama yang hasil QC-nya terkunci, jadi tidak ikut QC ulang. */
    lockedShipmentIds: string[];
}

export interface QcQueueEntry<S, I> {
    /** Null untuk data lama yang belum punya ReturnShipment. */
    shipment: S | null;
    /** Kosong bila RMA belum punya data barang. */
    item: I | undefined;
    /** Hasil QC-nya sudah ada dan dibuka lagi dari Investigasi karena salah input. */
    revision: boolean;
    waitingSince: Date | null;
    /** Alasan formnya belum bisa diisi karena QC ulang barang pertamanya, atau null (Issue #135). */
    waitingFor: string | null;
}

const toDate = (value: Time) => (value ? new Date(value) : null);

/** Satu baris per form yang harus diisi QC: paket yang belum dinilai, atau hasil yang harus direvisi. */
export function pendingQcEntries<S extends QueueShipment, I extends QueueItem>(order: QcQueueOrder<S, I>): QcQueueEntry<S, I>[] {
    const shipments = order.shipments ?? [];

    const revisions = order.returnItems.flatMap((item) => {
        const request = item.investigations?.find(allowsReQc);
        const latest = item.inspectionRecords?.[0];
        if (!request || !latest) return [];
        const shipment = shipments.find((s) => recordOfForm(item, s) === latest) ?? null;
        return [{ shipment, item, revision: true, waitingSince: toDate(request.updatedAt), waitingFor: null }];
    });
    const listed = new Set(revisions.map((r) => r.shipment?.id ?? null));

    if (shipments.length === 0) {
        const item = order.returnItems[0];
        const done = Boolean(item?.inspectionRecords?.[0] || item?.currentGrade);
        const waiting = order.qcReceivedAt && (!done || order.needsReQc) && !listed.has(null);
        return waiting
            ? [...revisions, { shipment: null, item, revision: false, waitingSince: toDate(order.qcReceivedAt), waitingFor: null }]
            : revisions;
    }

    const locked = new Set(order.lockedShipmentIds);
    const waiting = shipments.flatMap((shipment) => {
        if (!shipment.qcHandoverAt || !shipment.qcReceivedAt || listed.has(shipment.id)) return [];
        const item = itemOfForm(order.returnItems, shipment);
        const redo = order.needsReQc && !isReQcRound(shipment) && !locked.has(shipment.id);
        if (recordOfForm(item, shipment) && !redo) return [];
        if (item && coveringRound(shipment, { shipments, returnItems: order.returnItems }, item.id)) return [];
        const waitingFor = isReQcRound(shipment) ? null : reQcWait(item);
        return [{ shipment, item, revision: false, waitingSince: toDate(shipment.qcReceivedAt), waitingFor }];
    });
    return [...revisions, ...waiting];
}
