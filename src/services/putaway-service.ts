/** Penempatan barang ke rak setelah diterima Stock Control (Issue #67). */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ACTIVE_INSTRUCTION_STATUSES } from '@/lib/rl-instruction';
import { isWaitingPutaway, putawaySchema, resolveStorageDisposition } from '@/lib/putaway';
import { BLOCKING_INVESTIGATION_STATUSES } from '@/services/investigation-service';
import { executeDispositionWithinTx } from '@/services/disposition-execution-service';

const putawayInclude = {
    currentBin: { select: { binType: true } },
    returnOrder: { select: { rmaNumber: true, trackingNumber: true, warehouseReceivedAt: true } },
    inspectionRecords: {
        orderBy: { inspectedAt: 'desc' },
        take: 1,
        include: { shipment: { select: { warehouseReceivedAt: true, trackingNumber: true } } },
    },
    dispositionActions: { orderBy: { executedAt: 'desc' }, take: 1, select: { executedAt: true } },
    instructions: {
        where: { type: 'RE_QC', status: { in: ACTIVE_INSTRUCTION_STATUSES } },
        select: { id: true },
    },
    investigations: { where: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } }, select: { id: true } },
} satisfies Prisma.ReturnItemInclude;

const isWaiting = (item: Prisma.ReturnItemGetPayload<{ include: typeof putawayInclude }>) =>
    isWaitingPutaway({
        ...item,
        activeReQc: item.instructions.length > 0,
        blocked: item.investigations.length > 0,
    });

export class PutawayService {
    /** Barang yang sudah diterima SC dan belum di rak, beserta storage dan disposisi dari QC. */
    static async getQueue() {
        const [items, categories] = await Promise.all([
            prisma.returnItem.findMany({
                where: {
                    packingStatus: 'NOT_APPLICABLE',
                    outboundReleasedAt: null,
                    returnOrder: {
                        status: { in: ['GRADED', 'DISPOSITION_PENDING'] },
                        OR: [
                            { warehouseReceivedAt: { not: null } },
                            { shipments: { some: { warehouseReceivedAt: { not: null } } } },
                        ],
                    },
                },
                orderBy: [{ returnOrder: { rmaNumber: 'asc' } }, { createdAt: 'asc' }],
                include: putawayInclude,
            }),
            // Kategori nonaktif tetap dibaca karena barang lama masih memakainya.
            prisma.qcConfigOption.findMany({
                where: { optionType: 'CATEGORY' },
                select: { code: true, label: true, defaultBinType: true },
            }),
        ]);
        const categoryByCode = new Map(categories.map((c) => [c.code, c]));

        return items.filter(isWaiting).map((item) => {
            const qc = item.inspectionRecords[0];
            const category = qc?.qcCategoryCode ? categoryByCode.get(qc.qcCategoryCode) : undefined;
            return {
                id: item.id,
                rmaNumber: item.returnOrder.rmaNumber,
                awbs: [...new Set([item.returnOrder.trackingNumber, qc?.shipment?.trackingNumber].filter((a) => a != null))],
                sku: item.sku,
                productName: item.productName,
                quantity: item.quantity,
                graded: item.currentGrade !== null,
                storageCode: qc?.qcCategoryCode ?? null,
                storage: category?.label ?? qc?.qcCategoryLabel ?? null,
                binType: category?.defaultBinType ?? null,
                qcAction: qc?.qcActionLabel ?? null,
                disposition: resolveStorageDisposition(qc?.qcActionCode),
                notes: qc?.notes || qc?.physicalCondition || '',
            };
        });
    }

    /** Simpan banyak barang sekaligus; satu gagal berarti semuanya batal. */
    static async putaway(input: unknown, userId: string) {
        const { items: inputs } = putawaySchema.parse(input);
        const ids = inputs.map((i) => i.returnItemId);

        return await prisma.$transaction(async (tx) => {
            // Kunci RMA lalu barang (urutan tetap), supaya submit ganda antre dan ditolak oleh cek di bawah.
            await tx.$queryRaw`
                SELECT o.id FROM return_orders o
                WHERE o.id IN (SELECT "returnOrderId" FROM return_items WHERE id IN (${Prisma.join(ids)}))
                ORDER BY o.id FOR UPDATE`;
            await tx.$queryRaw`SELECT id FROM return_items WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;

            const items = await tx.returnItem.findMany({ where: { id: { in: ids } }, include: putawayInclude });
            const byId = new Map(items.map((i) => [i.id, i]));

            // Bin diproses berurutan supaya dua transaksi tidak saling mengunci.
            const ordered = [...inputs].sort((a, b) => (a.destinationBinId < b.destinationBinId ? -1 : 1));
            const stored: { rmaNumber: string; binCode: string }[] = [];
            for (const { returnItemId, destinationBinId, actionType } of ordered) {
                const item = byId.get(returnItemId);
                if (!item) throw new Error('Barang tidak ditemukan. Muat ulang halaman.');
                const label = `${item.returnOrder.rmaNumber} (${item.sku})`;
                if (!isWaiting(item)) {
                    throw new Error(`${label} tidak sedang menunggu putaway. Muat ulang halaman.`);
                }
                const disposition = resolveStorageDisposition(item.inspectionRecords[0]?.qcActionCode) ?? actionType;
                if (!disposition) throw new Error(`${label}: pilih disposisi terlebih dahulu.`);

                const result = await executeDispositionWithinTx(
                    tx,
                    { returnItemId, destinationBinId, actionType: disposition, notes: '' },
                    userId
                );
                stored.push({ rmaNumber: result.rmaNumber, binCode: result.destinationBinCode });
            }
            return stored;
        }, { timeout: 30_000 });
    }
}
