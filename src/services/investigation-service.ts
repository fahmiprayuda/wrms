import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
    CUSTODY_AUDIT_ACTIONS,
    CUSTODY_EVENT_LABELS,
    allowsReQc,
    canPerformInvestigationAction,
    deriveResponsibleParty,
    investigationActionSchema,
    resolveInvestigationTransition,
    type CustodyEvent,
    type InvestigationActionInput,
    type InvestigationState,
    type ResponsibleParty,
} from '@/lib/investigation';

type Tx = Prisma.TransactionClient;

/**
 * Status investigasi yang MENAHAN barang agar tidak muncul di "Siap Diserahkan" dan
 * tidak bisa diserahkan ke Packer. CLOSED_LOST ikut menahan karena barang sudah hilang (final).
 */
export const BLOCKING_INVESTIGATION_STATUSES = ['OPEN', 'PENDING_BAC', 'CLOSED_LOST'] as const;

/** Status investigasi yang masih berjalan (belum final). */
export const ACTIVE_STATUSES = ['OPEN', 'PENDING_BAC'] as const;

// ---------------------------------------------------------------------------
// Dipakai dari service lain (di dalam transaksi mereka)
// ---------------------------------------------------------------------------

/**
 * Buka investigasi untuk barang yang dikembalikan Packer.
 * Dipanggil dari PackerService.processPackerReceipt dalam transaksi yang sama.
 */
export async function openInvestigationWithinTx(
    tx: Tx,
    input: {
        returnItemId: string;
        packerManifestId: string;
        manifestNumber: string;
        packerNotes: string;
        openedById: string;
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
            packerManifestId: input.packerManifestId,
            packerNotes: input.packerNotes,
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
                manifestNumber: input.manifestNumber,
                reason: input.packerNotes,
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
            entityId: updated.returnItemId,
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
}

function readReceiveMethod(newState: Prisma.JsonValue | null): 'SCAN' | 'MANUAL' | null {
    if (newState && typeof newState === 'object' && !Array.isArray(newState)) {
        const m = (newState as Record<string, unknown>).receiveMethod;
        if (m === 'SCAN' || m === 'MANUAL') return m;
    }
    return null;
}

function readDetail(action: string, newState: Prisma.JsonValue | null): string | null {
    if (!newState || typeof newState !== 'object' || Array.isArray(newState)) return null;
    const s = newState as Record<string, unknown>;
    const parts: string[] = [];
    if (typeof s.manifestNumber === 'string') parts.push(`Manifest ${s.manifestNumber}`);
    if (typeof s.qcManifestNumber === 'string') parts.push(`Manifest ${s.qcManifestNumber}`);
    if (action === 'QC_MANIFEST_RECEIVED') {
        if (s.receiveMethod === 'MANUAL' && typeof s.manualReason === 'string') {
            parts.push(`Manual: ${s.manualReason}`);
        }
        if (s.receiveMethod === 'SCAN' && typeof s.scannedCode === 'string') {
            parts.push(`Scan: ${s.scannedCode}`);
        }
    }
    if (typeof s.reason === 'string') parts.push(s.reason);
    if (typeof s.bacNumber === 'string') parts.push(`BAC ${s.bacNumber}`);
    return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Kumpulkan event serah terima untuk sebuah barang dari audit log:
 * event level barang, level order (Inbound), dan level shipment (penerimaan QC).
 */
async function loadCustodyEvents(
    db: Tx | typeof prisma,
    items: Array<{ itemId: string; orderId: string; shipmentIds: string[] }>
) {
    const entityIds = Array.from(
        new Set(items.flatMap((i) => [i.itemId, i.orderId, ...i.shipmentIds]))
    );
    if (entityIds.length === 0) return new Map<string, InvestigationTimelineEntry[]>();

    const logs = await db.auditLog.findMany({
        where: { entityId: { in: entityIds }, action: { in: CUSTODY_AUDIT_ACTIONS } },
        include: { performedBy: { select: { id: true, name: true } } },
        orderBy: { performedAt: 'asc' },
    });

    const byEntity = new Map<string, typeof logs>();
    for (const log of logs) {
        const list = byEntity.get(log.entityId) ?? [];
        list.push(log);
        byEntity.set(log.entityId, list);
    }

    const result = new Map<string, InvestigationTimelineEntry[]>();
    for (const it of items) {
        const merged = [it.itemId, it.orderId, ...it.shipmentIds].flatMap((id) => byEntity.get(id) ?? []);
        merged.sort((a, b) => a.performedAt.getTime() - b.performedAt.getTime());
        result.set(
            it.itemId,
            merged.map((log) => ({
                id: log.id,
                action: log.action,
                performedById: log.performedById,
                label: CUSTODY_EVENT_LABELS[log.action] ?? log.action,
                performedAt: log.performedAt,
                performedByName: log.performedBy?.name ?? null,
                receiveMethod: readReceiveMethod(log.newState),
                detail: readDetail(log.action, log.newState),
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
    }));
}

// ---------------------------------------------------------------------------
// Service utama
// ---------------------------------------------------------------------------

export class InvestigationService {
    /**
     * Daftar investigasi untuk room Investigasi di sisi QC.
     * - active : OPEN + PENDING_BAC
     * - closed : RESOLVED + CLOSED_LOST (50 terbaru)
     */
    static async getInvestigations() {
        const include = {
            returnItem: {
                select: {
                    id: true,
                    sku: true,
                    productName: true,
                    quantity: true,
                    currentGrade: true,
                    packingStatus: true,
                    returnOrderId: true,
                    returnOrder: {
                        select: {
                            id: true,
                            rmaNumber: true,
                            trackingNumber: true,
                            tradeType: true,
                            shipments: { select: { id: true } },
                        },
                    },
                },
            },
            packerManifest: { select: { id: true, manifestNumber: true, receivedByPackerName: true } },
            openedBy: { select: { id: true, name: true } },
            resolvedBy: { select: { id: true, name: true } },
            bacRecordedBy: { select: { id: true, name: true } },
            responsibleUser: { select: { id: true, name: true } },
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

        const all = [...active, ...closed];
        const timelines = await loadCustodyEvents(
            prisma,
            all.map((inv) => ({
                itemId: inv.returnItemId,
                orderId: inv.returnItem.returnOrderId,
                shipmentIds: inv.returnItem.returnOrder.shipments.map((s) => s.id),
            }))
        );

        const enrich = (inv: (typeof all)[number]) => {
            const timeline = timelines.get(inv.returnItemId) ?? [];
            const responsible: ResponsibleParty = deriveResponsibleParty(toCustodyEvents(timeline));
            return {
                ...inv,
                returnItem: {
                    ...inv.returnItem,
                    returnOrder: {
                        id: inv.returnItem.returnOrder.id,
                        rmaNumber: inv.returnItem.returnOrder.rmaNumber,
                        trackingNumber: inv.returnItem.returnOrder.trackingNumber,
                        tradeType: inv.returnItem.returnOrder.tradeType,
                    },
                },
                timeline,
                responsible,
            };
        };

        return { active: active.map(enrich), closed: closed.map(enrich) };
    }

    /**
     * Aksi QC pada investigasi (kasus 1/2/3 + pencatatan BAC).
     * Pengecekan peran dilakukan di sini (bukan hanya di route) supaya konsisten.
     */
    static async performAction(
        input: InvestigationActionInput,
        userId: string,
        role: string | null | undefined
    ) {
        const validated = investigationActionSchema.parse(input);

        if (!canPerformInvestigationAction(role, validated.action)) {
            throw new Error(
                validated.action === 'RECORD_BAC'
                    ? 'Hanya Warehouse Lead atau Super Admin yang dapat mencatat nomor BAC.'
                    : 'Peran Anda tidak diizinkan menyelesaikan investigasi.'
            );
        }

        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const investigation = await tx.itemInvestigation.findUnique({
                where: { id: validated.investigationId },
                include: {
                    returnItem: {
                        select: {
                            id: true,
                            sku: true,
                            returnOrderId: true,
                            returnOrder: { select: { rmaNumber: true, shipments: { select: { id: true } } } },
                        },
                    },
                },
            });

            if (!investigation) {
                throw new Error('Investigasi tidak ditemukan.');
            }

            const current: InvestigationState = {
                status: investigation.status,
                rootCause: investigation.rootCause,
            };
            const next = resolveInvestigationTransition(current, validated.action);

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
                sku: investigation.returnItem.sku,
                rmaNumber: investigation.returnItem.returnOrder.rmaNumber,
            };

            if (validated.action === 'FOUND_AT_QC') {
                data.resolvedAt = now;
                data.resolvedBy = { connect: { id: userId } };
                auditState.reason = validated.notes || 'Fisik ditemukan di meja QC';
            } else if (validated.action === 'REQUEST_REQC') {
                auditAction = 'INVESTIGATION_REQC_REQUESTED';
                auditState.reason = validated.notes || 'Dibuka untuk revisi data QC (re-QC)';
                auditState.awaitingReQc = true;
            } else if (validated.action === 'NOT_FOUND') {
                auditAction = 'INVESTIGATION_NOT_FOUND';
                auditState.reason = validated.notes;
            } else if (validated.action === 'RECORD_BAC') {
                auditAction = 'INVESTIGATION_BAC_RECORDED';

                const timelines = await loadCustodyEvents(tx, [
                    {
                        itemId: investigation.returnItemId,
                        orderId: investigation.returnItem.returnOrderId,
                        shipmentIds: investigation.returnItem.returnOrder.shipments.map((s) => s.id),
                    },
                ]);
                const responsible = deriveResponsibleParty(
                    toCustodyEvents(timelines.get(investigation.returnItemId) ?? [])
                );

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
                    entityType: 'ReturnItem',
                    entityId: investigation.returnItemId,
                    action: auditAction,
                    previousState: { status: current.status, rootCause: current.rootCause },
                    newState: auditState as Prisma.InputJsonValue,
                    performedById: userId,
                },
            });

            return updated;
        });
    }
}

export { allowsReQc };
