/** Selesai Terima manifest Inbound → QC dan kasus "Ditolak QC" (Issue #83). */
import type { Prisma } from '@prisma/client';
import { COMEBACK_SHIPMENT_TYPES } from '@/constants/rma';
import { prisma } from '@/lib/prisma';
import { lockOrders } from '@/lib/row-lock';
import {
    canCompleteHandover,
    canResolveRejection,
    completeHandoverSchema,
    isVoided,
    MIN_REJECT_REASON,
    rejectionActionSchema,
    rejectionAlertKind,
    type RejectionAlert,
} from '@/lib/qc-rejection';
import { RmaStateMachine } from '@/services/rma-service';
import type { RmaStatus } from '@/types/domain';

type Tx = Prisma.TransactionClient;
type Shipment = Prisma.ReturnShipmentGetPayload<object>;

const CASE_LIMIT = 300;
/** Kedatangan paket saja, tanpa putaran QC ulang. */
const notReQc = { shipmentType: { not: 'RE_QC' } } satisfies Prisma.ReturnShipmentWhereInput;
const person = { select: { name: true } } as const;

/** Kunci manifest supaya scan terima dan Selesai Terima berjalan bergantian. Selalu sebelum mengunci RMA. */
export async function lockQcManifests(tx: Tx, ids: string[]): Promise<void> {
    for (const id of [...new Set(ids)].sort()) {
        await tx.$queryRaw`SELECT id FROM qc_handover_manifests WHERE id = ${id} FOR UPDATE`;
    }
}

/** Koli box pindah ke RMA lain di box yang sama, supaya total koli tetap sama dengan jumlah box fisik. */
async function moveBoxKoli(tx: Tx, shipment: Shipment, where: Prisma.ReturnShipmentWhereInput): Promise<number> {
    if (!shipment.boxId || shipment.koliCount === 0) return shipment.koliCount;
    const mate = await tx.returnShipment.findFirst({
        where: { ...where, boxId: shipment.boxId, id: { not: shipment.id } },
        orderBy: { boxIndex: 'asc' },
    });
    if (!mate) return shipment.koliCount;
    await tx.returnShipment.update({ where: { id: mate.id }, data: { koliCount: mate.koliCount + shipment.koliCount } });
    await tx.returnShipment.update({ where: { id: shipment.id }, data: { koliCount: 0 } });
    return 0;
}

/** Baris kedatangan untuk RMA lama yang belum punya, supaya kasusnya memakai jalur yang sama. */
export function createShipmentFromOrder(tx: Tx, o: Prisma.ReturnOrderGetPayload<object>) {
    return tx.returnShipment.create({
        data: {
            returnOrderId: o.id,
            trackingNumber: o.trackingNumber,
            courierName: o.courierName,
            koliCount: o.koliCount,
            handoverAt: o.handoverAt ?? o.receivedAt,
            handoverManifestId: o.handoverManifestId,
            receivedById: o.receivedById,
            qcHandoverAt: o.qcHandoverAt,
            qcHandoverManifestId: o.qcHandoverManifestId,
            qcReceivedAt: o.qcReceivedAt,
            qcReceivedById: o.qcReceivedById,
            qcReceiveMethod: o.qcReceiveMethod,
            qcReceiveManualReason: o.qcReceiveManualReason,
            weightKg: o.weightKg,
            warehouseHandoverAt: o.warehouseHandoverAt,
            warehouseHandoverById: o.warehouseHandoverById,
            warehouseHandoverManifestId: o.warehouseHandoverManifestId,
            warehouseReceivedAt: o.warehouseReceivedAt,
            warehouseReceivedById: o.warehouseReceivedById,
            scValidationStatus: o.scValidationStatus,
            scActualWeightKg: o.scActualWeightKg,
            scActualQty: o.scActualQty,
            scDiscrepancyNotes: o.scDiscrepancyNotes,
            scNotes: o.scNotes,
            scValidatedAt: o.scValidatedAt,
            scValidatedById: o.scValidatedById,
            scResolvedAt: o.scResolvedAt,
            scResolvedById: o.scResolvedById,
        },
    });
}

/**
 * Kedatangan pertama RMA, dibuat dulu untuk RMA lama yang belum punya. Hasil QC lama tanpa kedatangan ditautkan
 * ke sana, supaya serah terima QC ulang ke SC tidak ikut terhitung untuk hasil lama itu.
 */
export async function ensureFirstArrival(tx: Tx, orderId: string): Promise<Shipment> {
    const existing = await tx.returnShipment.findFirst({ where: { returnOrderId: orderId, ...notReQc }, orderBy: { shipmentSeq: 'asc' } });
    const first = existing ?? (await createShipmentFromOrder(tx, await tx.returnOrder.findUniqueOrThrow({ where: { id: orderId } })));
    await tx.inspectionRecord.updateMany({
        where: { shipmentId: null, returnItem: { returnOrderId: orderId } },
        data: { shipmentId: first.id },
    });
    return first;
}

async function ensureShipments(tx: Tx, manifestId: string): Promise<void> {
    const legacy = await tx.returnOrder.findMany({
        where: { qcHandoverManifestId: manifestId, qcReceivedAt: null, status: 'UNDER_INSPECTION', shipments: { none: {} } },
    });
    for (const o of legacy) await createShipmentFromOrder(tx, o);
}

async function rejectShipment(
    tx: Tx,
    shipment: Shipment,
    manifest: { id: string; manifestNumber: string; handedOverById: string },
    reason: string,
    userId: string
) {
    const order = await tx.returnOrder.findUniqueOrThrow({
        where: { id: shipment.returnOrderId },
        include: {
            shipments: { where: { ...notReQc, id: { not: shipment.id }, qcHandoverAt: { not: null } }, orderBy: { qcHandoverAt: 'desc' } },
            returnItems: { select: { _count: { select: { inspectionRecords: true } } } },
        },
    });
    const koliCount = await moveBoxKoli(tx, shipment, { qcHandoverManifestId: manifest.id, qcReceivedAt: { not: null } });
    await tx.returnShipment.update({
        where: { id: shipment.id },
        data: { qcHandoverAt: null, qcHandoverManifestId: null },
    });

    const previous = order.shipments[0];
    const status = RmaStateMachine.statusAfterQcRejection(order.status as RmaStatus, {
        inspected: order.returnItems.some((i) => i._count.inspectionRecords > 0),
        hasOtherArrivalAtQc: Boolean(previous),
    });
    await tx.returnOrder.update({
        where: { id: order.id },
        data: {
            status,
            qcHandoverAt: previous?.qcHandoverAt ?? null,
            qcHandoverManifestId: previous?.qcHandoverManifestId ?? null,
            ...(previous ? {} : { qcHandoverById: null }),
        },
    });

    const rejection = { qcManifestId: manifest.id, handedOverById: manifest.handedOverById, reason, rejectedById: userId, rejectedAt: new Date() };
    // Paket yang ditolak lagi saat diserahkan ulang tetap satu kasus; riwayatnya ada di audit log.
    const saved = await tx.qcRejection.upsert({
        where: { activeKey: shipment.id },
        update: { ...rejection, koliCount },
        create: {
            ...rejection,
            koliCount,
            activeKey: shipment.id,
            shipmentId: shipment.id,
            returnOrderId: order.id,
            shipmentType: shipment.shipmentType,
            trackingNumber: shipment.trackingNumber,
            courierName: shipment.courierName,
            boxId: shipment.boxId,
            boxIndex: shipment.boxIndex,
            boxRmaCount: shipment.boxRmaCount,
            arrivedAt: shipment.handoverAt,
            handoverManifestId: shipment.handoverManifestId,
            inputById: shipment.receivedById,
        },
    });
    await tx.auditLog.create({
        data: {
            entityType: 'ReturnOrder',
            entityId: order.id,
            action: 'QC_HANDOVER_REJECTED',
            previousState: { status: order.status },
            newState: { status, rejectionId: saved.id, qcManifestNumber: manifest.manifestNumber, reason, shipmentType: shipment.shipmentType },
            performedById: userId,
        },
    });
    return order.rmaNumber;
}

/** Kedatangan dibatalkan; salinannya tetap ada di kasus. RMA tanpa kedatangan lain kembali "belum datang". */
async function removeArrival(tx: Tx, rejection: { id: string; arrivedShipmentId: string | null }, shipment: Shipment) {
    const koliCount = await moveBoxKoli(tx, shipment, {});
    await tx.qcRejection.update({ where: { id: rejection.id }, data: { koliCount } });
    await tx.returnShipment.delete({ where: { id: shipment.id } });

    if (COMEBACK_SHIPMENT_TYPES.includes(shipment.shipmentType)) {
        // Baris barang yang dibuat untuk kedatangan ini; barang lamanya tetap tercatat sudah keluar.
        await tx.returnItem.deleteMany({
            where: {
                returnOrderId: shipment.returnOrderId,
                previousItemId: { not: null },
                inspectionRecords: { none: {} },
                outboundReleasedAt: null,
                currentBinId: null,
            },
        });
        await tx.returnOrder.update({ where: { id: shipment.returnOrderId }, data: { needsReQc: false, reQcReason: null } });
    }

    if (rejection.arrivedShipmentId) {
        await tx.returnShipment.update({ where: { id: rejection.arrivedShipmentId }, data: { shipmentSeq: shipment.shipmentSeq } });
    }
    const first = await tx.returnShipment.findFirst({ where: { returnOrderId: shipment.returnOrderId, ...notReQc }, orderBy: { shipmentSeq: 'asc' } });
    await tx.returnOrder.update({
        where: { id: shipment.returnOrderId },
        data: first
            ? { handoverAt: first.handoverAt, handoverManifestId: first.handoverManifestId }
            : { isHandoverComplete: false, handoverAt: null, handoverManifestId: null },
    });
}

/** QC men-scan paket yang kasusnya masih terbuka: barang ketemu, kasus tertutup sendiri. */
export async function closeFoundWithinTx(tx: Tx, shipment: { id: string; returnOrderId: string }, userId: string) {
    const rejection = await tx.qcRejection.findUnique({ where: { activeKey: shipment.id } });
    if (!rejection) return;
    await tx.qcRejection.update({
        where: { id: rejection.id },
        data: { status: 'SOLVED', activeKey: null, resolution: 'FOUND', resolvedById: userId, resolvedAt: new Date() },
    });
    await tx.auditLog.create({
        data: {
            entityType: 'ReturnOrder',
            entityId: shipment.returnOrderId,
            action: 'QC_REJECTION_SOLVED',
            previousState: { status: 'OPEN' },
            newState: { rejectionId: rejection.id, status: 'SOLVED', resolution: 'FOUND' },
            performedById: userId,
        },
    });
}

export class QcRejectionService {
    /** Tutup serah terima: paket yang belum di-scan ditolak dan menjadi kasus di Inbound. */
    static async completeHandover(input: unknown, user: { id: string; role: string | null | undefined }) {
        const { manifestId, reason } = completeHandoverSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            await lockQcManifests(tx, [manifestId]);
            const manifest = await tx.qcHandoverManifest.findUnique({ where: { id: manifestId } });
            if (!manifest) throw new Error('Manifest tidak ditemukan.');
            if (manifest.completedAt) throw new Error(`Serah terima ${manifest.manifestNumber} sudah selesai.`);
            if (!canCompleteHandover(manifest, user)) {
                throw new Error(`Hanya ${manifest.receivedByQcName ?? 'petugas QC'} atau Warehouse Lead yang bisa menutup serah terima ini.`);
            }

            await ensureShipments(tx, manifestId);
            const inManifest = { qcHandoverManifestId: manifestId };
            const missing = await tx.returnShipment.findMany({ where: { ...inManifest, qcReceivedAt: null }, orderBy: { id: 'asc' } });
            if (missing.length > 0) {
                if (reason.length < MIN_REJECT_REASON) {
                    throw new Error(`${missing.length} paket belum di-scan. Isi alasan penolakan (minimal ${MIN_REJECT_REASON} karakter).`);
                }
                await lockOrders(tx, missing.map((s) => s.returnOrderId));
            }

            const rejected: string[] = [];
            for (const { id } of missing) {
                // Dibaca ulang: koli bisa berubah saat paket lain di box yang sama ditolak.
                const shipment = await tx.returnShipment.findUniqueOrThrow({
                    where: { id },
                    include: { _count: { select: { inspectionRecords: true } }, returnOrder: { select: { rmaNumber: true } } },
                });
                if (shipment._count.inspectionRecords > 0) {
                    throw new Error(`${shipment.returnOrder.rmaNumber} sudah dinilai QC, jadi tidak bisa ditolak. Terima dulu paketnya.`);
                }
                rejected.push(await rejectShipment(tx, shipment, manifest, reason, user.id));
            }

            const [received, legacy] = await Promise.all([
                tx.returnShipment.findMany({ where: inManifest, select: { koliCount: true } }),
                tx.returnOrder.findMany({ where: { ...inManifest, shipments: { none: {} } }, select: { koliCount: true } }),
            ]);
            const packages = [...received, ...legacy];
            const note = rejected.length > 0 ? `Ditolak QC: ${rejected.join(', ')} (${reason})` : null;
            const completedAt = new Date();
            await tx.qcHandoverManifest.update({
                where: { id: manifestId },
                data: {
                    completedAt,
                    completedById: user.id,
                    needsPrint: packages.length > 0,
                    totalPackages: packages.length,
                    totalKoli: packages.reduce((n, p) => n + p.koliCount, 0),
                    notes: [manifest.notes, note].filter(Boolean).join('\n') || null,
                },
            });
            await tx.auditLog.create({
                data: {
                    entityType: 'QcHandoverManifest',
                    entityId: manifestId,
                    action: 'QC_HANDOVER_COMPLETED',
                    previousState: { totalPackages: manifest.totalPackages, totalKoli: manifest.totalKoli },
                    newState: {
                        qcManifestNumber: manifest.manifestNumber,
                        receivedByQcName: manifest.receivedByQcName,
                        receivedPackages: packages.length,
                        rejected,
                        reason: note ? reason : null,
                    },
                    performedById: user.id,
                },
            });
            return { id: manifestId, manifestNumber: manifest.manifestNumber, received: packages.length, rejected };
        });
    }

    /** Keputusan Warehouse Lead atas satu kasus. */
    static async performAction(id: string, input: unknown, user: { id: string; role: string | null | undefined }) {
        if (!canResolveRejection(user.role)) throw new Error('Hanya Warehouse Lead atau Super Admin yang bisa memutuskan kasus ini.');
        const action = rejectionActionSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            const found = await tx.qcRejection.findUnique({ where: { id }, select: { returnOrderId: true } });
            if (!found) throw new Error('Kasus tidak ditemukan.');
            await lockOrders(tx, [found.returnOrderId]);
            const rejection = await tx.qcRejection.findUniqueOrThrow({
                where: { id },
                include: { shipment: true, returnOrder: { select: { rmaNumber: true } } },
            });
            const { rmaNumber } = rejection.returnOrder;
            const audit = (name: string, newState: Prisma.InputJsonObject) =>
                tx.auditLog.create({
                    data: {
                        entityType: 'ReturnOrder',
                        entityId: rejection.returnOrderId,
                        action: name,
                        previousState: { status: rejection.status, resolution: rejection.resolution },
                        newState: { rejectionId: id, ...newState },
                        performedById: user.id,
                    },
                });

            if (action.action === 'APPROVE_RE_ARRIVAL') {
                if (rejection.resolution !== 'LOST') throw new Error('Izin terima ulang hanya untuk barang yang dinyatakan hilang.');
                if (rejection.reArrivalApprovedAt) throw new Error(`${rmaNumber} sudah diizinkan diterima lagi.`);
                await tx.qcRejection.update({
                    where: { id },
                    data: { reArrivalApprovedAt: new Date(), reArrivalApprovedById: user.id },
                });
                await audit('QC_REJECTION_RE_ARRIVAL_APPROVED', {});
                return { rmaNumber, message: `${rmaNumber} boleh diterima lagi di Inbound.` };
            }

            const { resolution, notes, bacNumber } = action;
            const correctRmaNumber = resolution === 'MISINPUT' ? action.correctRmaNumber.toUpperCase() : '';
            if (rejection.status !== 'OPEN' || !rejection.shipment) throw new Error(`Kasus ${rmaNumber} sudah selesai.`);
            if (rejection.shipment.qcHandoverAt) {
                throw new Error(`${rmaNumber} sedang diserahkan lagi ke QC. Tunggu hasil scan QC.`);
            }
            if (rejection.arrivedShipmentId && !isVoided(resolution)) {
                throw new Error(`${rmaNumber} sudah datang lagi di Inbound, jadi tidak bisa dinyatakan hilang.`);
            }
            if (correctRmaNumber && correctRmaNumber === rmaNumber.toUpperCase()) {
                throw new Error('RMA yang benar tidak boleh sama dengan RMA yang salah.');
            }

            await removeArrival(tx, rejection, rejection.shipment);
            const result = {
                resolution,
                resolutionNotes: notes || null,
                correctRmaNumber: correctRmaNumber || null,
                bacNumber: resolution === 'LOST' ? bacNumber : null,
            };
            await tx.qcRejection.update({
                where: { id },
                data: { ...result, status: 'SOLVED', activeKey: null, resolvedById: user.id, resolvedAt: new Date() },
            });
            await audit('QC_REJECTION_SOLVED', { status: 'SOLVED', ...result, trackingNumber: rejection.trackingNumber });
            return { rmaNumber, message: `Kasus ${rmaNumber} selesai.` };
        });
    }

    /** Kasus yang masih terbuka, tanpa rinciannya. */
    static async getOpenCases() {
        return await prisma.qcRejection.findMany({
            where: { status: 'OPEN' },
            select: { status: true, rejectedAt: true, shipment: { select: { qcHandoverAt: true } } },
        });
    }

    /** Kasus terbuka di atas, lalu yang terbaru. */
    static async list() {
        return await prisma.qcRejection.findMany({
            orderBy: [{ status: 'asc' }, { rejectedAt: 'desc' }],
            take: CASE_LIMIT,
            include: {
                returnOrder: { select: { rmaNumber: true } },
                shipment: { select: { qcHandoverAt: true } },
                qcManifest: { select: { manifestNumber: true } },
                inputBy: person,
                handedOverBy: person,
                rejectedBy: person,
                resolvedBy: person,
                reArrivalApprovedBy: person,
            },
        });
    }

    /** Peringatan saat RMA ini di-scan di Inbound, dari kasus terakhirnya. */
    static async getScanAlert(orderId: string, isHandoverComplete: boolean): Promise<RejectionAlert | null> {
        const [rejection, lastArrival] = await Promise.all([
            prisma.qcRejection.findFirst({
                where: { returnOrderId: orderId },
                orderBy: { rejectedAt: 'desc' },
                include: { shipment: { select: { qcHandoverAt: true } }, inputBy: person, resolvedBy: person },
            }),
            prisma.returnShipment.findFirst({
                where: { returnOrderId: orderId, ...notReQc },
                orderBy: { createdAt: 'desc' },
                select: { createdAt: true },
            }),
        ]);
        if (!rejection) return null;
        const kind = rejectionAlertKind(rejection, lastArrival?.createdAt ?? null);
        if (!kind) return null;
        return {
            kind,
            // Yang hilang hanya kedatangan susulannya: RMA masih di gudang dan boleh menerima paket lain.
            blocked: kind === 'LOST' && !isHandoverComplete,
            resolution: rejection.resolution,
            inputByName: rejection.inputBy.name,
            arrivedAt: rejection.arrivedAt,
            resolvedByName: rejection.resolvedBy?.name ?? null,
            correctRmaNumber: rejection.correctRmaNumber,
        };
    }
}
