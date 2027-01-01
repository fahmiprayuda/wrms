import type { Prisma, ShipmentType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { qtySelect } from '@/lib/units';
import {
    CUSTODY_AUDIT_ACTIONS,
    CUSTODY_EVENT_LABELS,
    allowsReQc,
    canPerformInvestigationAction,
    custodyDetail,
    deriveResponsibleParty,
    foundEvidenceProblem,
    INVESTIGATION_RESOLVER_ROLES,
    investigationActionSchema,
    isArrivalInspected,
    missingReportBlock,
    packageCaseStatus,
    reportMissingSchema,
    resolveInvestigationTransition,
    type CustodyEvent,
    type InvestigationActionInput,
    type InvestigationSource,
    type InvestigationState,
    type MissingPackage,
    type ResponsibleParty,
} from '@/lib/investigation';
import { COMEBACK_SHIPMENT_TYPES } from '@/constants/rma';
import { settleOrderIfComplete } from '@/lib/order-settlement';
import { currentItemsFirst } from '@/lib/qc-result';
import { isReQcRound, itemOfForm } from '@/lib/qc-form-name';
import { originLabel, originSelect } from '@/lib/package-content';
import { isMerged, mergeTicketSelect } from '@/lib/re-qc-coverage';
import { lockOrders } from '@/lib/row-lock';
import { arrivalAwbSelect, awbsOfItem } from '@/lib/shared-awb';
import { releaseBinWithinTx } from '@/services/disposition-execution-service';
import { leaveBoxWithinTx } from '@/services/sc-box-service';
import { leaveStockControlWithinTx } from '@/services/stock-control-service';
import { createShipmentFromOrder } from '@/services/qc-rejection-service';
import { assertNotSharedAwb } from '@/services/shared-awb-guard';

type Tx = Prisma.TransactionClient;

/**
 * Status investigasi yang MENAHAN barang agar tidak muncul di "Siap Diserahkan" dan
 * tidak bisa diserahkan ke Packer. CLOSED_LOST ikut menahan karena barang sudah hilang (final).
 */
export const BLOCKING_INVESTIGATION_STATUSES = ['OPEN', 'PENDING_BAC', 'CLOSED_LOST'] as const;

/** Status investigasi yang masih berjalan (belum final). */
export const ACTIVE_STATUSES = ['OPEN', 'PENDING_BAC'] as const;

const blocking = { some: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } } };
const comeback = { in: [...COMEBACK_SHIPMENT_TYPES] as ShipmentType[] };
/** Bukan paket yang pertama kali membawa barangnya. */
const notFirstCarrier = { in: [...comeback.in, 'SUPPLEMENTARY', 'RE_QC'] as ShipmentType[] };

/** Barang yang semua paketnya sedang dicari atau hilang; padanan query dari `packageCaseStatus` (Issue #85). */
export const packageMissingWhere: Prisma.ReturnItemWhereInput = {
    currentGrade: null,
    OR: [
        { arrival: { investigations: blocking } },
        {
            arrivalId: null,
            previousItemId: null,
            returnOrder: {
                shipments: {
                    some: { shipmentType: { notIn: notFirstCarrier.in } },
                    every: { OR: [{ shipmentType: notFirstCarrier }, { investigations: blocking }] },
                },
            },
        },
        {
            arrivalId: null,
            previousItemId: { not: null },
            returnOrder: {
                shipments: {
                    some: { shipmentType: comeback, investigations: blocking },
                    none: { shipmentType: comeback, investigations: { none: blocking.some }, inspectionRecords: { none: {} } },
                },
            },
        },
    ],
};

// ---------------------------------------------------------------------------
// Dipakai dari service lain (di dalam transaksi mereka)
// ---------------------------------------------------------------------------

/** Buka investigasi untuk satu barang: ditolak Packer, atau tidak ditemukan selama QC ulang. */
export async function openInvestigationWithinTx(
    tx: Tx,
    input: {
        returnItemId: string;
        source: Exclude<InvestigationSource, 'QC'>;
        notes: string;
        openedById: string;
        packerManifest?: { id: string; manifestNumber: string };
    }
) {
    const existing = await tx.itemInvestigation.findFirst({
        where: { returnItemId: input.returnItemId, status: { in: [...ACTIVE_STATUSES] } },
        select: { id: true },
    });
    if (existing) {
        throw new Error('Barang ini sudah memiliki investigasi yang masih berjalan.');
    }

    const investigation = await tx.itemInvestigation.create({
        data: {
            returnItemId: input.returnItemId,
            source: input.source,
            packerManifestId: input.packerManifest?.id,
            packerNotes: input.notes,
            openedById: input.openedById,
        },
    });

    await tx.auditLog.create({
        data: {
            entityType: 'ReturnItem',
            entityId: input.returnItemId,
            action: 'INVESTIGATION_OPENED',
            newState: {
                investigationId: investigation.id,
                ...(input.packerManifest ? { manifestNumber: input.packerManifest.manifestNumber } : {}),
                reason: input.notes,
            },
            performedById: input.openedById,
        },
    });

    return investigation;
}

/** Investigasi aktif sebuah barang (OPEN / PENDING_BAC), atau null. */
export async function getActiveInvestigationWithinTx(tx: Tx, returnItemId: string) {
    return await tx.itemInvestigation.findFirst({
        where: { returnItemId, status: { in: [...ACTIVE_STATUSES] } },
        orderBy: { openedAt: 'desc' },
    });
}

/**
 * Re-QC selesai (kasus 2): tutup investigasi yang dibuka untuk revisi -> RESOLVED.
 * Dipanggil dari InspectionService.recordInspection dalam transaksi yang sama.
 */
export async function completeReQcInvestigationWithinTx(
    tx: Tx,
    investigationId: string,
    state: InvestigationState,
    userId: string,
    summary: { qcActionCode?: string | null; shipOut: boolean }
) {
    const next = resolveInvestigationTransition(state, 'COMPLETE_REQC');
    const now = new Date();

    const updated = await tx.itemInvestigation.update({
        where: { id: investigationId },
        data: {
            status: next.status,
            rootCause: next.rootCause,
            resolvedAt: now,
            resolvedById: userId,
            resolutionNotes: summary.shipOut
                ? 'Data QC direvisi; barang tetap ship-out dan kembali ke antrean serah terima.'
                : 'Data QC direvisi; barang bukan ship-out dan masuk jalur QC → Stock Control.',
        },
    });

    await tx.auditLog.create({
        data: {
            entityType: 'ReturnItem',
            // Hanya kasus dari Packer yang bisa dibuka untuk revisi QC, dan kasus itu selalu menunjuk ke barang.
            entityId: updated.returnItemId!,
            action: 'INVESTIGATION_RESOLVED',
            previousState: { status: state.status, rootCause: state.rootCause },
            newState: {
                investigationId,
                status: next.status,
                rootCause: next.rootCause,
                qcActionCode: summary.qcActionCode ?? null,
                shipOut: summary.shipOut,
            },
            performedById: userId,
        },
    });

    return updated;
}

// ---------------------------------------------------------------------------
// Timeline & penanggung jawab
// ---------------------------------------------------------------------------

export interface InvestigationTimelineEntry {
    id: string;
    action: string;
    performedById: string;
    label: string;
    performedAt: Date;
    performedByName: string | null;
    receiveMethod: 'SCAN' | 'MANUAL' | null;
    detail: string | null;
    qcManifestId: string | null;
}

function readReceiveMethod(newState: Prisma.JsonValue | null): 'SCAN' | 'MANUAL' | null {
    if (newState && typeof newState === 'object' && !Array.isArray(newState)) {
        const m = (newState as Record<string, unknown>).receiveMethod;
        if (m === 'SCAN' || m === 'MANUAL') return m;
    }
    return null;
}

interface CustodyTarget {
    /** ID investigasi. */
    key: string;
    itemId: string | null;
    order: { id: string; qcHandoverManifestId: string | null };
    shipments: { id: string; qcHandoverManifestId: string | null }[];
}

/**
 * Kumpulkan event serah terima untuk setiap investigasi dari audit log: event level barang, order (Inbound),
 * kedatangan (penerimaan QC), dan penutupan manifest Inbound → QC.
 */
async function loadCustodyEvents(db: Tx | typeof prisma, targets: CustodyTarget[]) {
    const manifestOf = (t: CustodyTarget) => new Map([t.order, ...t.shipments].map((e) => [e.id, e.qcHandoverManifestId]));
    const entityIdsOf = (t: CustodyTarget) => [
        ...new Set([t.itemId, ...[...manifestOf(t)].flat()].filter((id): id is string => Boolean(id))),
    ];
    const result = new Map<string, InvestigationTimelineEntry[]>();
    if (targets.length === 0) return result;

    const logs = await db.auditLog.findMany({
        where: { entityId: { in: [...new Set(targets.flatMap(entityIdsOf))] }, action: { in: CUSTODY_AUDIT_ACTIONS } },
        include: { performedBy: { select: { id: true, name: true } } },
        orderBy: { performedAt: 'asc' },
    });
    const byEntity = new Map<string, typeof logs>();
    for (const log of logs) byEntity.set(log.entityId, [...(byEntity.get(log.entityId) ?? []), log]);

    for (const t of targets) {
        const manifests = manifestOf(t);
        const merged = entityIdsOf(t).flatMap((id) => byEntity.get(id) ?? []);
        merged.sort((a, b) => a.performedAt.getTime() - b.performedAt.getTime());
        result.set(
            t.key,
            merged.map((log) => ({
                id: log.id,
                action: log.action,
                performedById: log.performedById,
                label: CUSTODY_EVENT_LABELS[log.action] ?? log.action,
                performedAt: log.performedAt,
                performedByName: log.performedBy?.name ?? null,
                receiveMethod: readReceiveMethod(log.newState),
                detail: custodyDetail(log.action, log.newState),
                qcManifestId: log.entityType === 'QcHandoverManifest' ? log.entityId : (manifests.get(log.entityId) ?? null),
            }))
        );
    }
    return result;
}

function toCustodyEvents(timeline: InvestigationTimelineEntry[]): CustodyEvent[] {
    return timeline.map((e) => ({
        action: e.action,
        performedAt: e.performedAt,
        performedById: e.performedById,
        performedByName: e.performedByName,
        receiveMethod: e.receiveMethod,
        qcManifestId: e.qcManifestId,
    }));
}

// ---------------------------------------------------------------------------
// Service utama
// ---------------------------------------------------------------------------

const person = { select: { id: true, name: true } } as const;
const orderSelect = {
    id: true,
    rmaNumber: true,
    trackingNumber: true,
    tradeType: true,
    qcHandoverManifestId: true,
    shipments: { select: { ...arrivalAwbSelect, qcHandoverManifestId: true } },
} satisfies Prisma.ReturnOrderSelect;
const itemSelect = {
    id: true,
    sku: true,
    productName: true,
    ...qtySelect,
    ...originSelect,
    previousItemId: true,
    arrivalId: true,
    mergedIntoId: true,
} satisfies Prisma.ReturnItemSelect;

/** Barang atau paket yang diinvestigasi, beserta RMA-nya. */
const subjectInclude = {
    returnItem: { select: { ...itemSelect, returnOrder: { select: orderSelect } } },
    returnShipment: {
        select: {
            id: true,
            trackingNumber: true,
            shipmentSeq: true,
            shipmentType: true,
            qcHandoverManifestId: true,
            returnOrder: { select: { ...orderSelect, returnItems: { orderBy: { createdAt: 'asc' }, select: itemSelect } } },
        },
    },
} satisfies Prisma.ItemInvestigationInclude;

type InvestigationSubject = Prisma.ItemInvestigationGetPayload<{ include: typeof subjectInclude }>;

/** Kasus paket yang tidak ditemukan QC menunjuk ke kedatangannya, kasus lain menunjuk ke barang. */
function subjectOf(inv: InvestigationSubject) {
    if (inv.returnShipment) {
        const { returnOrder: order, ...shipment } = inv.returnShipment;
        const items = currentItemsFirst(order.returnItems);
        const own = itemOfForm(items, shipment);
        return {
            source: inv.source,
            order,
            awbs: [shipment.trackingNumber],
            // Paket susulan yang belum dinilai belum punya barang, jadi qty-nya juga belum diketahui.
            item: own ?? (items[0] ? { ...items[0], quantity: null, pcsPerQty: null, physicalPcs: null } : null),
            shipment,
            entity: { entityType: 'ReturnShipment', entityId: shipment.id },
        };
    }
    if (!inv.returnItem) throw new Error('Investigasi tidak menunjuk ke barang atau paket mana pun.');
    const { returnOrder: order, ...item } = inv.returnItem;
    return {
        source: inv.source,
        order,
        awbs: awbsOfItem(inv.returnItem),
        item,
        shipment: null,
        entity: { entityType: 'ReturnItem', entityId: item.id },
    };
}

const custodyTargetOf = (inv: InvestigationSubject): CustodyTarget => {
    const { order, item, shipment } = subjectOf(inv);
    return { key: inv.id, itemId: shipment ? null : (item?.id ?? null), order, shipments: shipment ? [shipment] : order.shipments };
};

export class InvestigationService {
    /**
     * Daftar investigasi untuk room Investigasi di sisi QC.
     * - active : OPEN + PENDING_BAC
     * - closed : RESOLVED + CLOSED_LOST (50 terbaru)
     */
    static async getInvestigations() {
        const include = {
            ...subjectInclude,
            packerManifest: { select: { id: true, manifestNumber: true, receivedByPackerName: true } },
            openedBy: person,
            resolvedBy: person,
            bacRecordedBy: person,
            responsibleUser: person,
        } satisfies Prisma.ItemInvestigationInclude;

        const [active, closed] = await Promise.all([
            prisma.itemInvestigation.findMany({
                where: { status: { in: [...ACTIVE_STATUSES] } },
                orderBy: { openedAt: 'asc' },
                include,
            }),
            prisma.itemInvestigation.findMany({
                where: { status: { in: ['RESOLVED', 'CLOSED_LOST'] } },
                orderBy: { updatedAt: 'desc' },
                take: 50,
                include,
            }),
        ]);

        const timelines = await loadCustodyEvents(prisma, [...active, ...closed].map(custodyTargetOf));

        const enrich = ({ returnItem, returnShipment, ...inv }: (typeof active)[number]) => {
            const { source, order, awbs, item, shipment } = subjectOf({ ...inv, returnItem, returnShipment });
            const timeline = timelines.get(inv.id) ?? [];
            const responsible: ResponsibleParty = deriveResponsibleParty(toCustodyEvents(timeline));
            return {
                ...inv,
                source,
                rmaNumber: order.rmaNumber,
                trackingNumber: awbs[0] ?? order.trackingNumber,
                item: item && {
                    sku: item.sku,
                    productName: item.productName,
                    origin: originLabel(item),
                    quantity: item.quantity,
                    pcsPerQty: item.pcsPerQty,
                    physicalPcs: item.physicalPcs,
                },
                shipment: shipment && { shipmentSeq: shipment.shipmentSeq, shipmentType: shipment.shipmentType },
                timeline,
                responsible,
            };
        };

        return { active: active.map(enrich), closed: closed.map(enrich) };
    }

    /** Kasus yang belum ditutup, tanpa riwayat dan data barangnya. */
    static async getActiveCases() {
        return await prisma.itemInvestigation.findMany({
            where: { status: { in: [...ACTIVE_STATUSES] } },
            select: { status: true, rootCause: true, source: true, openedAt: true, updatedAt: true },
        });
    }

    /** Paket dan barang QC ulang yang sedang dicari, untuk mencocokkan hasil scan di halaman QC (Issue #85, #113). */
    static async getMissingPackages(): Promise<MissingPackage[]> {
        const cases = await prisma.itemInvestigation.findMany({
            where: { status: { in: [...ACTIVE_STATUSES] }, source: { in: ['QC', 'RE_QC'] } },
            include: subjectInclude,
        });
        return cases.map((c) => {
            const { order, awbs } = subjectOf(c);
            return { investigationId: c.id, rmaNumber: order.rmaNumber, awbs };
        });
    }

    /**
     * QC melaporkan paket yang sudah diterima tetapi tidak ditemukan saat mau diperiksa (Issue #85), atau barang
     * QC ulang yang tidak sampai dari Stock Control (Issue #113).
     */
    static async reportMissing(input: unknown, user: { id: string; role: string | null | undefined }) {
        if (!(INVESTIGATION_RESOLVER_ROLES as readonly string[]).includes(user.role ?? '')) {
            throw new Error('Hanya petugas QC, Warehouse Lead, atau Super Admin yang bisa melaporkan paket tidak ditemukan.');
        }
        const { returnOrderId, shipmentId, notes } = reportMissingSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            // Bergantian dengan penilaian QC, pengisian data barang, dan laporan lain untuk RMA yang sama.
            await lockOrders(tx, [returnOrderId]);
            const order = await tx.returnOrder.findUnique({
                where: { id: returnOrderId },
                include: {
                    qcHandoverManifest: { select: { manifestNumber: true, completedAt: true } },
                    returnItems: {
                        select: {
                            id: true,
                            inspectionRecords: { select: { shipmentId: true } },
                            investigations: { select: { status: true } },
                        },
                        orderBy: { createdAt: 'asc' },
                    },
                    shipments: {
                        include: {
                            qcHandoverManifest: { select: { manifestNumber: true, completedAt: true } },
                            investigations: { select: { status: true, openedAt: true, resolvedAt: true } },
                            rlInstruction: { select: { returnItemId: true } },
                            mergeTicket: { select: mergeTicketSelect },
                        },
                    },
                },
            });
            if (!order) throw new Error('RMA tidak ditemukan.');
            const shipment = shipmentId ? order.shipments.find((s) => s.id === shipmentId) : null;
            if (shipmentId ? !shipment : order.shipments.length > 0) throw new Error('Pilih kedatangan paket yang tidak ditemukan.');

            const reQcItem = isReQcRound(shipment)
                ? order.returnItems.find((i) => i.id === shipment?.rlInstruction?.returnItemId)
                : undefined;
            const arrival = shipment ?? order;
            const blocked = missingReportBlock({
                rmaNumber: order.rmaNumber,
                qcReceivedAt: arrival.qcReceivedAt,
                manifest: arrival.qcHandoverManifest,
                inspected: isMerged(shipment) || isArrivalInspected(order.returnItems.flatMap((i) => i.inspectionRecords), shipment ?? null),
                investigations: reQcItem ? reQcItem.investigations : shipment?.investigations,
                reQc: Boolean(reQcItem),
            });
            if (blocked) throw new Error(blocked);

            // Putaran QC ulang yang dimintanya tetap jalan tanpa paket ini. Kalau ketemu, QC bisa meminta disatukan lagi.
            if (shipment?.mergeTicketId) await tx.returnShipment.update({ where: { id: shipment.id }, data: { mergeTicketId: null } });

            if (reQcItem) {
                const { id } = await openInvestigationWithinTx(tx, {
                    returnItemId: reQcItem.id,
                    source: 'RE_QC',
                    notes,
                    openedById: user.id,
                });
                return { investigationId: id, rmaNumber: order.rmaNumber };
            }

            const target = shipment ?? (await createShipmentFromOrder(tx, order));
            const investigation = await tx.itemInvestigation.create({
                data: { returnShipmentId: target.id, source: 'QC', packerNotes: notes, openedById: user.id },
            });
            await tx.auditLog.create({
                data: {
                    entityType: 'ReturnShipment',
                    entityId: target.id,
                    action: 'INVESTIGATION_OPENED',
                    newState: { investigationId: investigation.id, rmaNumber: order.rmaNumber, reason: notes },
                    performedById: user.id,
                },
            });
            return { investigationId: investigation.id, rmaNumber: order.rmaNumber };
        });
    }

    /**
     * Aksi pada investigasi (kasus 1/2/3 + pencatatan BAC).
     * Pengecekan peran dilakukan di sini (bukan hanya di route) supaya konsisten.
     */
    static async performAction(
        input: InvestigationActionInput,
        userId: string,
        role: string | null | undefined
    ) {
        const validated = investigationActionSchema.parse(input);
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const findCase = () =>
                tx.itemInvestigation.findUnique({ where: { id: validated.investigationId }, include: subjectInclude });
            const found = await findCase();
            if (!found) throw new Error('Investigasi tidak ditemukan.');
            if (!canPerformInvestigationAction(role, validated.action, found.source)) {
                throw new Error(
                    validated.action === 'RECORD_BAC'
                        ? 'Hanya Warehouse Lead atau Super Admin yang dapat mencatat nomor BAC.'
                        : 'Peran Anda tidak diizinkan menyelesaikan investigasi.'
                );
            }
            await lockOrders(tx, [subjectOf(found).order.id]);
            // Dibaca ulang setelah RMA terkunci: petugas lain bisa saja baru menyelesaikannya.
            const investigation = (await findCase())!;
            const { source, order, awbs, item, shipment, entity } = subjectOf(investigation);

            const current: InvestigationState = {
                status: investigation.status,
                rootCause: investigation.rootCause,
            };
            const next = resolveInvestigationTransition(current, validated.action, source);

            const data: Prisma.ItemInvestigationUpdateInput = {
                status: next.status,
                rootCause: next.rootCause,
                resolutionNotes: validated.notes || investigation.resolutionNotes,
            };
            let auditAction = 'INVESTIGATION_RESOLVED';
            const auditState: Record<string, unknown> = {
                investigationId: investigation.id,
                status: next.status,
                rootCause: next.rootCause,
                sku: item?.sku ?? null,
                rmaNumber: order.rmaNumber,
            };

            if (validated.action === 'FOUND_AT_QC') {
                if (source !== 'PACKER') {
                    const problem = foundEvidenceProblem(validated, { rmaNumber: order.rmaNumber, awbs });
                    if (problem) throw new Error(problem);
                    if (validated.scannedCode) await assertNotSharedAwb(tx, validated.scannedCode, order.rmaNumber);
                    auditState.scannedCode = validated.scannedCode ?? null;
                    auditState.reason = validated.notes || 'Fisik ketemu';
                    if (source === 'RE_QC' && item) await receiveFoundReQc(tx, item.id, order.rmaNumber, validated, userId, now);
                } else {
                    auditState.reason = validated.notes || 'Fisik ditemukan di meja QC';
                }
                data.resolvedAt = now;
                data.resolvedBy = { connect: { id: userId } };
            } else if (validated.action === 'REQUEST_REQC') {
                auditAction = 'INVESTIGATION_REQC_REQUESTED';
                auditState.reason = validated.notes || 'Dibuka untuk revisi data QC (re-QC)';
                auditState.awaitingReQc = true;
            } else if (validated.action === 'NOT_FOUND') {
                auditAction = 'INVESTIGATION_NOT_FOUND';
                auditState.reason = validated.notes;
            } else if (validated.action === 'RECORD_BAC') {
                auditAction = 'INVESTIGATION_BAC_RECORDED';

                const timelines = await loadCustodyEvents(tx, [custodyTargetOf(investigation)]);
                const responsible = deriveResponsibleParty(toCustodyEvents(timelines.get(investigation.id) ?? []));

                data.bacNumber = validated.bacNumber;
                data.bacRecordedAt = now;
                data.bacRecordedBy = { connect: { id: userId } };
                data.resolvedAt = now;
                data.resolvedBy = { connect: { id: userId } };
                if (responsible.userId) {
                    data.responsibleUser = { connect: { id: responsible.userId } };
                }
                data.responsibleStage = responsible.stage;

                auditState.bacNumber = validated.bacNumber;
                auditState.responsibleUserId = responsible.userId;
                auditState.responsibleStage = responsible.stage;
                auditState.lacksScanEvidence = responsible.lacksScanEvidence;
                auditState.incompleteChain = responsible.incompleteChain;
            }

            const updated = await tx.itemInvestigation.update({
                where: { id: investigation.id },
                data,
            });

            await tx.auditLog.create({
                data: {
                    ...entity,
                    action: auditAction,
                    previousState: { status: current.status, rootCause: current.rootCause },
                    newState: auditState as Prisma.InputJsonValue,
                    performedById: userId,
                },
            });

            if (validated.action === 'RECORD_BAC') {
                if (shipment) await cancelReQcOfLostItems(tx, order.id);
                else if (item) await closeLostItem(tx, item.id, validated.bacNumber!, userId, now);
                await settleOrderIfComplete(tx, order.id, userId, `Barang dinyatakan hilang (BAC ${validated.bacNumber})`);
            }

            return updated;
        });
    }
}

/** Barang QC ulang yang ketemu sebelum sempat di-scan terima langsung tercatat diterima QC (Issue #113). */
async function receiveFoundReQc(
    tx: Tx,
    returnItemId: string,
    rmaNumber: string,
    evidence: { scannedCode?: string; notes?: string },
    userId: string,
    now: Date
) {
    const round = await tx.returnShipment.findFirst({ where: { rlInstruction: { activeKey: returnItemId }, qcReceivedAt: null } });
    if (!round) return;
    const receiveMethod = evidence.scannedCode ? 'SCAN' : 'MANUAL';
    const manualReason = evidence.scannedCode ? null : (evidence.notes ?? null);
    await tx.returnShipment.update({
        where: { id: round.id },
        data: { qcReceivedAt: now, qcReceivedById: userId, qcReceiveMethod: receiveMethod, qcReceiveManualReason: manualReason },
    });
    await tx.auditLog.create({
        data: {
            entityType: 'ReturnShipment',
            entityId: round.id,
            action: 'QC_MANIFEST_RECEIVED',
            previousState: { qcReceivedAt: null },
            newState: {
                rmaNumber,
                reQcSeq: round.reQcSeq,
                qcReceivedAt: now.toISOString(),
                qcReceivedById: userId,
                receiveMethod,
                scannedCode: evidence.scannedCode ?? null,
                manualReason,
            },
            performedById: userId,
        },
    });
}

/** Barang yang hilang di rak, QC ulang, atau Packer: tiketnya ditutup dan bin tidak lagi mencatat barangnya (Issue #113, #133). */
async function closeLostItem(tx: Tx, returnItemId: string, bacNumber: string, userId: string, now: Date) {
    const rejectReason = `Barang hilang (BAC ${bacNumber})`;
    const ticket = await tx.rlInstruction.findUnique({ where: { activeKey: returnItemId } });
    if (ticket) {
        await tx.rlInstruction.update({
            where: { id: ticket.id },
            data: { status: 'CANCELLED', activeKey: null, closedById: userId, closedAt: now, rejectReason },
        });
        await tx.auditLog.create({
            data: {
                entityType: 'ReturnItem',
                entityId: returnItemId,
                action: 'RL_INSTRUCTION_CANCELLED',
                newState: { ticketNumber: ticket.ticketNumber, reason: rejectReason },
                performedById: userId,
            },
        });
    }
    // Yang hilang saat dicari di rak masih tercatat di SC; yang hilang di QC atau Packer sudah keluar saat diserahkan.
    await leaveStockControlWithinTx(tx, returnItemId, { reason: 'LOST', detail: bacNumber, picId: userId, at: now });
    await leaveBoxWithinTx(tx, [returnItemId]);
    const { currentBinId, quantity } = await tx.returnItem.findUniqueOrThrow({
        where: { id: returnItemId },
        select: { currentBinId: true, quantity: true },
    });
    if (!currentBinId) return;
    await releaseBinWithinTx(tx, currentBinId, quantity);
    await tx.returnItem.update({ where: { id: returnItemId }, data: { currentBinId: null } });
}

/** Barang yang datang lagi lalu hilang tidak perlu QC ulang; tanpa ini RMA-nya tidak pernah selesai. */
async function cancelReQcOfLostItems(tx: Tx, orderId: string) {
    const order = await tx.returnOrder.findUniqueOrThrow({
        where: { id: orderId },
        select: {
            needsReQc: true,
            returnItems: {
                where: { previousItemId: { not: null }, currentGrade: null, mergedIntoId: null, outboundReleasedAt: null },
                select: { arrivalId: true, previousItemId: true, currentGrade: true },
            },
            shipments: {
                orderBy: [{ shipmentSeq: 'asc' }, { reQcSeq: 'asc' }],
                select: { id: true, shipmentType: true, investigations: { select: { status: true } } },
            },
        },
    });
    if (!order.needsReQc || order.returnItems.length === 0) return;
    if (!order.returnItems.every((i) => packageCaseStatus(i, order.shipments) === 'CLOSED_LOST')) return;
    await tx.returnOrder.update({ where: { id: orderId }, data: { needsReQc: false, reQcReason: null } });
}

export { allowsReQc };
