/** Arsip hasil QC: hasil terbaru per barang per kedatangan beserta riwayatnya (Issue #69). Hanya membaca. */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { arrivalsOnly, isReQcRound, qcFormName } from '@/lib/qc-form-name';
import { containsPattern, parseInspectedRange, qcEditLock } from '@/lib/qc-result';
import { utc } from '@/lib/sql';
import { missingPackageLock, packageCaseStatus } from '@/lib/investigation';
import { isMerged, mergedRound, mergeTicketSelect, mergeWait } from '@/lib/re-qc-coverage';
import { BLOCKING_INVESTIGATION_STATUSES } from '@/services/investigation-service';

export const QC_RESULT_PAGE_SIZE = 50;

/** Relasi barang yang dibutuhkan aturan kunci edit. */
export const qcLockItemInclude = {
    investigations: {
        where: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } },
        orderBy: { openedAt: 'desc' },
        select: { status: true, rootCause: true, source: true, updatedAt: true },
    },
} satisfies Prisma.ReturnItemInclude;

const scHandoverSelect = {
    warehouseHandoverAt: true,
    warehouseReceivedAt: true,
    scValidationStatus: true,
} as const;

/** Data RMA yang dibutuhkan aturan kunci edit. */
export const qcLockOrderSelect = {
    ...scHandoverSelect,
    shipments: {
        orderBy: [{ shipmentSeq: 'asc' }, { reQcSeq: 'asc' }],
        select: {
            id: true,
            shipmentType: true,
            shipmentSeq: true,
            reQcSeq: true,
            qcReceivedAt: true,
            ...scHandoverSelect,
            investigations: { select: { status: true } },
            /** Tiket QC ulang yang diminta dari form kedatangan ini. */
            mergeTicket: { select: mergeTicketSelect },
            /** Hanya untuk putaran QC ulang: tiket asalnya. */
            rlInstructionId: true,
            rlInstruction: {
                select: { id: true, ticketNumber: true, returnItemId: true, reason: true, qcDoneAt: true, createdBy: { select: { name: true } } },
            },
            _count: { select: { inspectionRecords: true } },
        },
    },
} satisfies Prisma.ReturnOrderSelect;

type LockItem = Prisma.ReturnItemGetPayload<{ include: typeof qcLockItemInclude }>;
type LockOrder = Prisma.ReturnOrderGetPayload<{ select: typeof qcLockOrderSelect }>;

/** Form lain untuk barang yang sudah masuk QC ulang (Issue #113). Hasil yang berlaku adalah form QC ulang terakhirnya. */
function reQcLock(item: LockItem, shipments: LockOrder['shipments'], shipmentId: string | null | undefined): string | null {
    const last = shipments.findLastIndex((s) => s.rlInstruction?.returnItemId === item.id);
    const target = shipments.findIndex((s) => s.id === shipmentId);
    if (last < 0) return null;
    const round = shipments[last];
    if (target === last) return round.qcReceivedAt ? null : 'Barang belum di-scan terima QC.';
    if (round._count.inspectionRecords === 0) return `Barang sedang QC ulang. Isi ${qcFormName(round)} dulu.`;
    return target < last && shipments[target]?._count.inspectionRecords > 0 ? `Hasil ini sudah digantikan ${qcFormName(round)}.` : null;
}

/** Alasan form ini terkunci karena barangnya disatukan dengan barang lain lewat QC ulang, atau null (Issue #139). */
function mergeLock(target: LockOrder['shipments'][number], shipments: LockOrder['shipments']): string | null {
    if (!isMerged(target)) return mergeWait(target);
    const round = mergedRound(target, shipments);
    return `${isReQcRound(target) ? 'Barang' : 'Paket'} ini sudah dinilai bersama ${round ? qcFormName(round) : target.mergeTicket!.ticketNumber}.`;
}

/**
 * Alasan hasil QC barang ini pada kedatangan tersebut terkunci, atau null. `item` kosong untuk paket susulan yang belum
 * punya barang.
 */
export function getQcEditLock(item: LockItem | null | undefined, order: LockOrder, shipmentId: string | null | undefined): string | null {
    // Tanpa ID kedatangan (data lama), kedatangan yang sudah diserahkan ke SC yang menentukan.
    const arrivals = arrivalsOnly(order.shipments);
    const scHandover = shipmentId
        ? order.shipments.find((s) => s.id === shipmentId)
        : (arrivals.findLast((s) => s.warehouseHandoverAt) ?? arrivals.at(-1) ?? order);
    if (!scHandover) return 'Kedatangan bukan bagian dari RMA ini.';
    // Barang yang paketnya tidak ada juga tidak bisa dinilai lewat kedatangan lain (Issue #85).
    const packageCase = item ? packageCaseStatus(item, order.shipments) : null;
    const missing = missingPackageLock([
        ...('investigations' in scHandover ? scHandover.investigations : []),
        ...(packageCase ? [{ status: packageCase }] : []),
    ]);
    if (missing) return missing;

    const target = order.shipments.find((s) => s.id === shipmentId);
    const merged = target && mergeLock(target, order.shipments);
    if (merged) return merged;
    if (!item) return null;
    if (item.mergedIntoId) return 'Barang ini sudah disatukan dengan barang lain lewat QC Ulang.';

    const locked = qcEditLock({
        ...item,
        investigation: item.investigations.find((i) => i.status === 'CLOSED_LOST') ?? item.investigations[0] ?? null,
        scHandover,
    });
    return locked ?? reQcLock(item, order.shipments, shipmentId);
}

export interface QcResultFilter {
    query: string;
    category: string;
    action: string;
    from: string;
    to: string;
    page: number;
}

/** Hasil terbaru per barang per kedatangan. */
const latestRecords = Prisma.sql`(
    SELECT DISTINCT ON ("returnItemId", "shipmentId") *
    FROM inspection_records
    ORDER BY "returnItemId", "shipmentId", "inspectedAt" DESC, id DESC
)`;

const rangeConditions = (range: { gte?: Date; lt?: Date }) => [
    ...(range.gte ? [Prisma.sql`r."inspectedAt" >= ${utc(range.gte)}`] : []),
    ...(range.lt ? [Prisma.sql`r."inspectedAt" < ${utc(range.lt)}`] : []),
];

const inspector = { select: { name: true } } as const;

export class QcResultService {
    /** Jumlah barang selesai per petugas pada rentang tanggal WIB, dihitung dari hasil terbaru. */
    static async countByInspector(from: string, to: string) {
        const conditions = [Prisma.sql`TRUE`, ...rangeConditions(parseInspectedRange(from, to))];
        return await prisma.$queryRaw<{ id: string; name: string; lastSeenAt: Date | null; done: number }[]>`
            SELECT u.id, u.name, u."lastSeenAt", COUNT(*)::int AS done
            FROM ${latestRecords} r
            JOIN users u ON u.id = r."inspectorId"
            WHERE ${Prisma.join(conditions, ' AND ')}
            GROUP BY u.id, u.name, u."lastSeenAt"`;
    }

    static async getResults(filter: QcResultFilter) {
        const range = parseInspectedRange(filter.from, filter.to);
        const pattern = containsPattern(filter.query.trim());
        const conditions = [
            Prisma.sql`TRUE`,
            ...(filter.category ? [Prisma.sql`r."qcCategoryCode" = ${filter.category}`] : []),
            ...(filter.action ? [Prisma.sql`r."qcActionCode" = ${filter.action}`] : []),
            ...rangeConditions(range),
            ...(filter.query.trim()
                ? [
                      Prisma.sql`(o."rmaNumber" ILIKE ${pattern} OR o."orderItemId" ILIKE ${pattern}
                          OR o."trackingNumber" ILIKE ${pattern} OR s."trackingNumber" ILIKE ${pattern}
                          OR i."productName" ILIKE ${pattern} OR i.sku ILIKE ${pattern} OR u.name ILIKE ${pattern})`,
                  ]
                : []),
        ];
        // Filter diterapkan setelah hasil terbaru dipilih, supaya hasil lama tidak muncul kembali.
        const source = Prisma.sql`
            FROM ${latestRecords} r
            JOIN return_items i ON i.id = r."returnItemId"
            JOIN return_orders o ON o.id = i."returnOrderId"
            JOIN users u ON u.id = r."inspectorId"
            LEFT JOIN return_shipments s ON s.id = r."shipmentId"
            WHERE ${Prisma.join(conditions, ' AND ')}`;

        const [{ total }] = await prisma.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total ${source}`;
        const pageCount = Math.max(1, Math.ceil(total / QC_RESULT_PAGE_SIZE));
        const page = Math.min(Math.max(1, Math.trunc(filter.page) || 1), pageCount);
        const ids = await prisma.$queryRaw<{ id: string }[]>`
            SELECT r.id ${source}
            ORDER BY r."inspectedAt" DESC, r.id DESC
            LIMIT ${QC_RESULT_PAGE_SIZE} OFFSET ${(page - 1) * QC_RESULT_PAGE_SIZE}`;

        const records = await prisma.inspectionRecord.findMany({
            where: { id: { in: ids.map((r) => r.id) } },
            orderBy: [{ inspectedAt: 'desc' }, { id: 'desc' }],
            include: {
                inspector,
                shipment: { select: { shipmentSeq: true, shipmentType: true, reQcSeq: true } },
                returnItem: {
                    include: {
                        ...qcLockItemInclude,
                        returnOrder: {
                            select: { rmaNumber: true, orderItemId: true, status: true, notes: true, ...qcLockOrderSelect },
                        },
                        inspectionRecords: { orderBy: [{ inspectedAt: 'desc' }, { id: 'desc' }], include: { inspector } },
                    },
                },
            },
        });

        const rows = records.map(({ returnItem, ...record }) => ({
            ...record,
            item: { id: returnItem.id, sku: returnItem.sku, productName: returnItem.productName, quantity: returnItem.quantity },
            order: {
                rmaNumber: returnItem.returnOrder.rmaNumber,
                orderItemId: returnItem.returnOrder.orderItemId,
                status: returnItem.returnOrder.status,
                notes: returnItem.returnOrder.notes,
            },
            lock: getQcEditLock(returnItem, returnItem.returnOrder, record.shipmentId),
            /** Hasil sebelumnya untuk kedatangan yang sama, terbaru di atas. */
            history: returnItem.inspectionRecords.filter((r) => r.shipmentId === record.shipmentId && r.id !== record.id),
        }));
        return { rows, total, page, pageCount };
    }
}
