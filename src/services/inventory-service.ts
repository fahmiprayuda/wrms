/** Daftar barang yang masih di gudang beserta posisinya (Issue #51). Hanya membaca. */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ACTIVE_INSTRUCTION_STATUSES } from '@/lib/rl-instruction';
import { BLOCKING_INVESTIGATION_STATUSES } from '@/services/investigation-service';
import { getItemPosition, POSITION_STAGES, type PositionStage } from '@/lib/item-position';
import { packageCaseStatus } from '@/lib/investigation';
import { originLabel, originSelect } from '@/lib/package-content';
import { isWaitingPutaway } from '@/lib/putaway';
import { mergeTicketSelect } from '@/lib/re-qc-coverage';
import { arrivalAwbSelect } from '@/lib/shared-awb';
import { todayInWib } from '@/lib/wib';

export const INVENTORY_PAGE_SIZE = 50;

/** Relasi yang dibutuhkan untuk menentukan posisi barang. Dipakai juga oleh halaman RL. */
export const positionInclude = {
    returnOrder: {
        select: {
            rmaNumber: true,
            trackingNumber: true,
            status: true,
            isHandoverComplete: true,
            handoverAt: true,
            qcHandoverAt: true,
            qcReceivedAt: true,
            warehouseReceivedAt: true,
            qcRejections: { where: { status: 'OPEN' }, select: { id: true } },
            // Putaran QC ulang bukan paket yang datang; posisinya dibaca dari tiketnya.
            shipments: {
                where: { shipmentType: { not: 'RE_QC' } },
                orderBy: { shipmentSeq: 'asc' },
                select: {
                    ...arrivalAwbSelect,
                    handoverAt: true,
                    qcHandoverAt: true,
                    qcReceivedAt: true,
                    investigations: { where: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } }, select: { status: true } },
                },
            },
        },
    },
    arrival: originSelect.arrival,
    currentBin: { select: { code: true, binType: true } },
    inspectionRecords: {
        orderBy: { inspectedAt: 'desc' },
        take: 1,
        select: { shipmentId: true, qcCategoryCode: true, shipment: { select: { warehouseReceivedAt: true } } },
    },
    dispositionActions: { orderBy: { executedAt: 'desc' }, take: 1, select: { executedAt: true, actionType: true } },
    investigations: { where: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } }, select: { id: true, status: true, source: true } },
    instructions: {
        where: { status: { in: ACTIVE_INSTRUCTION_STATUSES } },
        select: {
            id: true,
            type: true,
            ticketNumber: true,
            sentToQcAt: true,
            destinationBin: { select: { binType: true } },
            reQcShipment: { select: { qcReceivedAt: true, mergeTicket: { select: mergeTicketSelect } } },
        },
    },
} satisfies Prisma.ReturnItemInclude;

export type PositionedItem = Prisma.ReturnItemGetPayload<{ include: typeof positionInclude }>;

/**
 * Waktu datang dan serah terima QC dari kedatangan yang membawa barang ini. Serah terima paket berikutnya menimpa waktu
 * di RMA, jadi barang pertama pun dibaca dari kedatangannya sendiri; RMA-nya hanya untuk data lama tanpa kedatangan.
 */
function arrivalOf(item: PositionedItem) {
    const { shipments, ...order } = item.returnOrder;
    const own =
        shipments.find((s) => s.id === item.arrivalId) ??
        (item.previousItemId ? shipments.at(-1) : shipments.findLast((s) => s.shipmentType === 'MAIN'));
    return {
        arrivedAt: own?.handoverAt ?? order.handoverAt,
        sentToQc: Boolean((own ?? order).qcHandoverAt),
        qcReceivedAt: (own ?? order).qcReceivedAt,
    };
}

/** Tiket QC ulang yang barangnya sudah diserahkan ke QC dan belum dinilai. */
const reQcAtQcOf = (item: PositionedItem) => item.instructions.find((t) => t.type === 'RE_QC' && t.sentToQcAt);

export function positionOf(item: PositionedItem) {
    const atQc = reQcAtQcOf(item);
    return getItemPosition({
        packingStatus: item.packingStatus,
        reconciliationStatus: item.outboundReconciliationStatus,
        bin: item.currentBin,
        graded: Boolean(item.currentGrade),
        sentToQc: arrivalOf(item).sentToQc,
        rejectedByQc: item.returnOrder.qcRejections.length > 0,
        waitingPutaway: isWaitingPutaway({
            ...item,
            atReQc: Boolean(atQc),
            blocked: item.investigations.length > 0,
        }),
        investigationStatus: item.investigations[0]?.status ?? packageCaseStatus(item, item.returnOrder.shipments),
        reQcAtQc: atQc ? { received: Boolean(atQc.reQcShipment?.qcReceivedAt) } : null,
    });
}

/** Selisih hari kalender WIB. */
export function daysInWarehouse(since: Date, now: Date = new Date()): number {
    return Math.max(0, Math.round((Date.parse(todayInWib(now)) - Date.parse(todayInWib(since))) / 86_400_000));
}

/** Barang yang masih di gudang. */
const inWarehouseWhere = {
    outboundReleasedAt: null,
    // Sudah diwakili barang hasil QC ulang (Issue #139).
    mergedIntoId: null,
    investigations: { none: { status: 'CLOSED_LOST' } },
    returnOrder: { status: { not: 'CANCELLED' } },
    // Registrasi manual belum punya bukti serah terima kurir, tapi barangnya sudah di bin staging.
    AND: [{ OR: [{ returnOrder: { isHandoverComplete: true } }, { currentBinId: { not: null } }] }],
} satisfies Prisma.ReturnItemWhereInput;

/** RMA di luar Master Data: fisiknya sudah di gudang, baris barangnya baru dibuat saat QC melengkapi data (Issue #81). */
const orderWithoutItemsWhere = {
    returnItems: { none: {} },
    isHandoverComplete: true,
    status: { not: 'CANCELLED' },
} satisfies Prisma.ReturnOrderWhereInput;

const withCases = {
    qcRejections: { where: { status: 'OPEN' }, select: { id: true } },
    shipments: positionInclude.returnOrder.select.shipments,
} satisfies Prisma.ReturnOrderInclude;

function stageWithoutItems(order: Prisma.ReturnOrderGetPayload<{ include: typeof withCases }>): PositionStage {
    const packageCase = packageCaseStatus(null, order.shipments);
    if (packageCase) return packageCase === 'CLOSED_LOST' ? 'LOST' : 'INVESTIGATION';
    if (order.qcHandoverAt) return 'QC';
    return order.qcRejections.length > 0 ? 'INVESTIGATION' : 'INBOUND';
}

export interface InventoryFilter {
    query?: string;
    stage?: string;
    tradeType?: string;
    page?: number;
}

export class InventoryService {
    /** Tahap dan tujuan setiap barang di gudang, untuk ringkasan dashboard. RMA tanpa data barang dihitung satu barang. */
    static async getFlowItems() {
        const [items, ordersWithoutItems] = await Promise.all([
            prisma.returnItem.findMany({ where: inWarehouseWhere, include: positionInclude }),
            prisma.returnOrder.findMany({
                where: orderWithoutItemsWhere,
                include: withCases,
            }),
        ]);
        return [
            ...items.map((item) => {
                const atQc = reQcAtQcOf(item);
                return {
                    stage: positionOf(item).stage,
                    qcReceivedAt: atQc ? (atQc.reQcShipment?.qcReceivedAt ?? null) : arrivalOf(item).qcReceivedAt,
                    instructionType: item.instructions[0]?.type ?? null,
                    dispositionType: item.dispositionActions[0]?.actionType ?? null,
                };
            }),
            ...ordersWithoutItems.map((order) => ({
                stage: stageWithoutItems(order),
                qcReceivedAt: order.qcReceivedAt,
                instructionType: null,
                dispositionType: null,
            })),
        ];
    }

    /** Posisi tiap barang satu RMA, per ID barang, untuk detail RMA. */
    static async getOrderPositions(returnOrderId: string): Promise<Record<string, string>> {
        const items = await prisma.returnItem.findMany({ where: { returnOrderId }, include: positionInclude });
        return Object.fromEntries(items.map((i) => [i.id, i.outboundReleasedAt ? 'Sudah keluar gudang' : positionOf(i).label]));
    }

    static async getInventory({ query, stage, tradeType, page = 1 }: InventoryFilter) {
        const q = query?.trim();
        const contains = q ? { contains: q, mode: 'insensitive' as const } : null;

        const where: Prisma.ReturnItemWhereInput = {
            ...inWarehouseWhere,
            ...(tradeType === 'TD' || tradeType === 'TC' || tradeType === 'CC' ? { tradeType } : {}),
            ...(contains
                ? {
                      OR: [
                          { sku: contains },
                          { productName: contains },
                          { returnOrder: { rmaNumber: contains } },
                          { returnOrder: { trackingNumber: contains } },
                          { returnOrder: { shipments: { some: { trackingNumber: contains } } } },
                      ],
                  }
                : {}),
        };

        // Posisi dihitung di aplikasi, jadi filter posisi dan paginasi dilakukan setelah query.
        const [items, ordersWithoutItems] = await Promise.all([
            prisma.returnItem.findMany({ where, include: positionInclude }),
            // Tipe trade-nya belum diketahui, jadi tidak ikut filter tipe trade.
            tradeType
                ? []
                : prisma.returnOrder.findMany({
                      where: {
                          ...orderWithoutItemsWhere,
                          ...(contains
                              ? {
                                    OR: [
                                        { rmaNumber: contains },
                                        { trackingNumber: contains },
                                        { shipments: { some: { trackingNumber: contains } } },
                                    ],
                                }
                              : {}),
                      },
                      include: withCases,
                  }),
        ]);
        const incompleteRows = ordersWithoutItems.map((order) => {
            const since = order.handoverAt ?? order.createdAt;
            const orderStage = stageWithoutItems(order);
            return {
                id: order.id,
                rmaNumber: order.rmaNumber,
                awb: order.trackingNumber,
                origin: null,
                sku: null,
                productName: null,
                quantity: null,
                pcsPerQty: null,
                physicalPcs: null,
                tradeType: null,
                grade: null,
                position: { stage: orderStage, label: POSITION_STAGES[orderStage] },
                since,
                days: daysInWarehouse(since),
                ticketNumber: null,
            };
        });
        const itemRows = items
            .map((item) => {
                const since = arrivalOf(item).arrivedAt ?? item.createdAt;
                return {
                    id: item.id,
                    rmaNumber: item.returnOrder.rmaNumber,
                    awb: item.returnOrder.shipments.find((s) => s.id === item.arrivalId)?.trackingNumber ?? item.returnOrder.trackingNumber,
                    origin: originLabel(item),
                    sku: item.sku,
                    productName: item.productName,
                    quantity: item.quantity,
                    pcsPerQty: item.pcsPerQty,
                    physicalPcs: item.physicalPcs,
                    tradeType: item.tradeType,
                    grade: item.currentGrade,
                    position: positionOf(item),
                    since,
                    days: daysInWarehouse(since),
                    ticketNumber: item.instructions[0]?.ticketNumber ?? null,
                };
            });
        const rows = [...itemRows, ...incompleteRows]
            // Hilang sebelum dinilai baru diketahui setelah posisinya dihitung (Issue #85).
            .filter((row) => row.position.stage !== 'LOST')
            .filter((row) => !stage || !(stage in POSITION_STAGES) || row.position.stage === (stage as PositionStage))
            .sort((a, b) => a.since.getTime() - b.since.getTime());

        const pageCount = Math.max(1, Math.ceil(rows.length / INVENTORY_PAGE_SIZE));
        const current = Math.min(Math.max(1, Math.trunc(page) || 1), pageCount);
        return {
            rows: rows.slice((current - 1) * INVENTORY_PAGE_SIZE, current * INVENTORY_PAGE_SIZE),
            total: rows.length,
            totalQty: rows.reduce((n, r) => n + (r.quantity ?? 0), 0),
            page: current,
            pageCount,
        };
    }
}
