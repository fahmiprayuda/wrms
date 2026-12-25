/** Arsip hasil QC: hasil terbaru per barang per kedatangan beserta riwayatnya (Issue #69). Hanya membaca. */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ACTIVE_INSTRUCTION_STATUSES } from '@/lib/rl-instruction';
import { containsPattern, parseInspectedRange, qcEditLock } from '@/lib/qc-result';
import { missingPackageLock, packageCaseStatus } from '@/lib/investigation';
import { BLOCKING_INVESTIGATION_STATUSES } from '@/services/investigation-service';

export const QC_RESULT_PAGE_SIZE = 50;

/** Relasi barang yang dibutuhkan aturan kunci edit. */
export const qcLockItemInclude = {
    investigations: {
        where: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } },
        orderBy: { openedAt: 'desc' },
        select: { status: true, rootCause: true },
    },
    instructions: {
        where: { type: 'RE_QC', status: { in: ACTIVE_INSTRUCTION_STATUSES } },
        select: { sentToQcAt: true, reQcReturnManifestId: true },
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
    shipments: { orderBy: { shipmentSeq: 'asc' }, select: {
            id: true,
            shipmentType: true,
            qcReceivedAt: true,
            ...scHandoverSelect,
            investigations: { where: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } }, select: { status: true } },
        },
    },
} satisfies Prisma.ReturnOrderSelect;

type LockItem = Prisma.ReturnItemGetPayload<{ include: typeof qcLockItemInclude }>;
type LockOrder = Prisma.ReturnOrderGetPayload<{ select: typeof qcLockOrderSelect }>;

/** Alasan hasil QC barang ini pada kedatangan tersebut terkunci, atau null. */
export function getQcEditLock(item: LockItem, order: LockOrder, shipmentId: string | null | undefined): string | null {
    // Tanpa ID kedatangan (data lama), kedatangan yang sudah diserahkan ke SC yang menentukan.
    const scHandover = shipmentId
        ? order.shipments.find((s) => s.id === shipmentId)
        : (order.shipments.findLast((s) => s.warehouseHandoverAt) ?? order.shipments.at(-1) ?? order);
    if (!scHandover) return 'Kedatangan bukan bagian dari RMA ini.';
    // Barang yang paketnya tidak ada juga tidak bisa dinilai lewat kedatangan lain (Issue #85).
    const packageCase = packageCaseStatus(item, order.shipments);
    const missing = missingPackageLock([
        ...('investigations' in scHandover ? scHandover.investigations : []),
        ...(packageCase ? [{ status: packageCase }] : []),
    ]);
    if (missing) return missing;

    return qcEditLock({
        ...item,
        investigation: item.investigations.find((i) => i.status === 'CLOSED_LOST') ?? item.investigations[0] ?? null,
        reQcAtQc: item.instructions.some((t) => t.sentToQcAt && !t.reQcReturnManifestId),
        scHandover,
    });
}

export interface QcResultFilter {
    query: string;
    category: string;
    action: string;
    from: string;
    to: string;
    page: number;
}

/** Kolom waktu tersimpan sebagai UTC tanpa zona, jadi pembandingnya tidak boleh ikut zona waktu sesi database. */
const utc = (date: Date) => Prisma.sql`CAST(${date.toISOString().slice(0, 23)}::text AS timestamp)`;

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
                shipment: { select: { shipmentSeq: true, shipmentType: true } },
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
