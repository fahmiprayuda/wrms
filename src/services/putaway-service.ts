/** Penempatan barang ke rak setelah diterima Stock Control (Issue #67, #101). */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { lockOrdersOfItems } from '@/lib/row-lock';
import { ACTIVE_INSTRUCTION_STATUSES } from '@/lib/rl-instruction';
import { errorMessage } from '@/lib/error-message';
import { isWaitingPutaway, notWaitingReason, PUTAWAY_STATUSES, putawayBlock, putawaySchema, scReceivedAt } from '@/lib/putaway';
import { currentItems } from '@/lib/qc-result';
import { sharedAwbMessage, type AwbPackage } from '@/lib/shared-awb';
import { startOfWibDay } from '@/lib/wib';
import { BLOCKING_INVESTIGATION_STATUSES } from '@/services/investigation-service';
import { positionInclude, positionOf } from '@/services/inventory-service';
import { boxMembersWithinTx, loadBoxes } from '@/services/sc-box-service';
import { executeDispositionWithinTx } from '@/services/disposition-execution-service';
import { assertStorageFree, loadStorageClaims } from '@/services/same-storage-service';
import { originLabel, originSelect } from '@/lib/package-content';

const putawayInclude = {
    arrival: originSelect.arrival,
    currentBin: { select: { binType: true } },
    returnOrder: { select: { rmaNumber: true, trackingNumber: true, warehouseReceivedAt: true, scNotes: true } },
    inspectionRecords: {
        orderBy: { inspectedAt: 'desc' },
        take: 1,
        include: { shipment: { select: { warehouseReceivedAt: true, trackingNumber: true, scNotes: true } } },
    },
    dispositionActions: { orderBy: { executedAt: 'desc' }, take: 1, select: { executedAt: true } },
    instructions: {
        where: { type: 'RE_QC', status: { in: ACTIVE_INSTRUCTION_STATUSES }, sentToQcAt: { not: null } },
        select: { id: true },
    },
    investigations: { where: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } }, select: { id: true } },
} satisfies Prisma.ReturnItemInclude;

const isWaiting = (item: Prisma.ReturnItemGetPayload<{ include: typeof putawayInclude }>) =>
    isWaitingPutaway({
        ...item,
        atReQc: item.instructions.length > 0,
        blocked: item.investigations.length > 0,
    });

export class PutawayService {
    /** Barang yang sudah diterima SC dan belum di rak, beserta storage dari QC. */
    static async getQueue() {
        const [items, categories] = await Promise.all([
            prisma.returnItem.findMany({
                where: {
                    packingStatus: 'NOT_APPLICABLE',
                    outboundReleasedAt: null,
                    mergedIntoId: null,
                    returnOrder: {
                        status: { in: PUTAWAY_STATUSES },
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
        const waiting = items.filter(isWaiting);
        const [boxes, claims] = await Promise.all([loadBoxes(waiting), loadStorageClaims(prisma, [...new Set(waiting.map((i) => i.returnOrderId))])]);

        return waiting.map((item) => {
            const qc = item.inspectionRecords[0];
            const category = qc?.qcCategoryCode ? categoryByCode.get(qc.qcCategoryCode) : undefined;
            return {
                id: item.id,
                rmaNumber: item.returnOrder.rmaNumber,
                /** Keterangan untuk barang dari paket susulan (Issue #139). */
                origin: originLabel(item),
                arrivalId: item.arrivalId,
                claims: claims.get(item.returnOrderId) ?? [],
                // AWB paket susulan hanya milik barangnya sendiri.
                awbs: [...new Set([item.arrivalId ? null : item.returnOrder.trackingNumber, qc?.shipment?.trackingNumber].filter((a) => a != null))],
                sku: item.sku,
                productName: item.productName,
                quantity: item.quantity,
                pcsPerQty: item.pcsPerQty,
                physicalPcs: item.physicalPcs,
                graded: item.currentGrade !== null,
                storageCode: qc?.qcCategoryCode ?? null,
                storage: category?.label ?? qc?.qcCategoryLabel ?? null,
                binType: category?.defaultBinType ?? null,
                notes: qc?.notes || qc?.physicalCondition || '',
                scNotes: (qc?.shipment ?? item.returnOrder).scNotes,
                receivedAt: scReceivedAt(item),
                box: boxes.get(item.scBoxId ?? '')?.box ?? null,
            };
        });
    }

    /** Semua RMA di AWB yang sedang antre, supaya AWB bersama dikenali walaupun RMA lainnya tidak antre. */
    static async getAwbPackages(awbs: string[]): Promise<AwbPackage[]> {
        const trackingNumber = { in: [...new Set(awbs)] };
        const [orders, shipments] = await Promise.all([
            prisma.returnOrder.findMany({ where: { trackingNumber }, select: { rmaNumber: true, trackingNumber: true } }),
            prisma.returnShipment.findMany({
                where: { trackingNumber },
                select: { trackingNumber: true, returnOrder: { select: { rmaNumber: true } } },
            }),
        ]);
        return [...orders, ...shipments.map((s) => ({ rmaNumber: s.returnOrder.rmaNumber, trackingNumber: s.trackingNumber }))];
    }

    /** Jumlah barang yang di-putaway hari ini (WIB). */
    static async countStoredToday() {
        return await prisma.dispositionAction.count({ where: { actionType: 'STORED', executedAt: { gte: startOfWibDay() } } });
    }

    /** Alasan kode yang di-scan tidak ada di antrean. `waiting` berarti barangnya baru saja masuk antrean. */
    static async explainScan(rawCode: string): Promise<{ waiting: boolean; message: string }> {
        const code = rawCode.trim();
        const same = { equals: code, mode: 'insensitive' as const };
        const include = { returnItems: { include: positionInclude }, shipments: { select: { scValidationStatus: true } } };
        const byRma = code ? await prisma.returnOrder.findMany({ where: { rmaNumber: same }, include }) : [];
        const orders =
            byRma.length > 0 || !code
                ? byRma
                : await prisma.returnOrder.findMany({
                      where: { OR: [{ trackingNumber: same }, { shipments: { some: { trackingNumber: same } } }] },
                      include,
                      take: 20,
                  });
        if (orders.length === 0) return { waiting: false, message: `${code} tidak dikenal. Periksa lagi barcode-nya.` };
        if (orders.length > 1) return { waiting: false, message: sharedAwbMessage(code, orders.map((o) => o.rmaNumber)) };

        const [order] = orders;
        const name = order.rmaNumber.toUpperCase() === code.toUpperCase() ? order.rmaNumber : `${code} (${order.rmaNumber})`;
        if (order.status === 'CANCELLED') return { waiting: false, message: `${name} sudah dibatalkan.` };
        // Barang yang sudah digantikan kedatangan berikutnya bukan barang yang sedang dipegang petugas.
        const items = currentItems(order.returnItems);
        if (items.length === 0) return { waiting: false, message: `${name} belum diterima Stock Control, data barangnya belum dilengkapi.` };

        const positions = items.map((item) => ({ ...positionOf(item), released: item.outboundReleasedAt !== null }));
        const blocks = items
            .filter((_, i) => positions[i].stage === 'WAITING_PUTAWAY' && !positions[i].released)
            .map((item) => putawayBlock({ graded: item.currentGrade !== null, rmaStatus: order.status }));
        if (blocks.includes(null)) return { waiting: true, message: `${name} baru masuk antrean. Scan sekali lagi.` };
        if (blocks.length > 0) return { waiting: false, message: `${name} ${blocks[0]}` };
        const held = [order, ...order.shipments].some((o) => o.scValidationStatus === 'DISCREPANCY');
        return { waiting: false, message: `${name} ${notWaitingReason({ ...positions[0], held })}` };
    }

    /** Simpan banyak barang sekaligus; satu gagal berarti semuanya batal. */
    static async putaway(input: unknown, userId: string) {
        const { items: inputs } = putawaySchema.parse(input);
        const ids = inputs.map((i) => i.returnItemId);

        return await prisma.$transaction(async (tx) => {
            // Submit ganda antre di sini, lalu ditolak oleh cek di bawah.
            await lockOrdersOfItems(tx, ids);

            const items = await tx.returnItem.findMany({ where: { id: { in: ids } }, include: putawayInclude });
            const byId = new Map(items.map((i) => [i.id, i]));

            // Isi satu box harus tetap di bin yang sama (Issue #123).
            const binOf = new Map(inputs.map((i) => [i.returnItemId, i.destinationBinId]));
            const boxed = await boxMembersWithinTx(tx, ids);
            for (const mate of boxed) {
                const first = boxed.find((m) => m.scBoxId === mate.scBoxId && binOf.has(m.id))!;
                if ((binOf.get(mate.id) ?? mate.currentBinId) === binOf.get(first.id)) continue;
                const pair = `${first.returnOrder.rmaNumber} satu box dengan ${mate.returnOrder.rmaNumber}`;
                throw new Error(
                    mate.currentBin && !binOf.has(mate.id)
                        ? `${pair} yang ada di ${mate.currentBin.code}. Simpan di bin itu, atau betulkan tanda box-nya di Storage.`
                        : `${pair}. Simpan bersama di bin yang sama.`
                );
            }

            // Bin diproses berurutan supaya dua transaksi tidak saling mengunci.
            const ordered = [...inputs].sort((a, b) => (a.destinationBinId < b.destinationBinId ? -1 : 1));
            const stored: { rmaNumber: string; binCode: string }[] = [];
            for (const { returnItemId, destinationBinId } of ordered) {
                const item = byId.get(returnItemId);
                if (!item) throw new Error('Barang tidak ditemukan. Muat ulang halaman.');
                if (!isWaiting(item)) {
                    throw new Error(`${item.returnOrder.rmaNumber} (${item.sku}) tidak sedang menunggu putaway. Muat ulang halaman.`);
                }

                const bin = await tx.inventoryBin.findUnique({ where: { id: destinationBinId }, select: { binType: true } });
                if (bin) await assertStorageFree(tx, { ...item, rmaNumber: item.returnOrder.rmaNumber }, bin.binType);
                const result = await executeDispositionWithinTx(
                    tx,
                    { returnItemId, destinationBinId, actionType: 'STORED', notes: '' },
                    userId
                ).catch((error: unknown) => {
                    throw new Error(`${item.returnOrder.rmaNumber}: ${errorMessage(error, 'gagal disimpan.')}`, { cause: error });
                });
                stored.push({ rmaNumber: result.rmaNumber, binCode: result.destinationBinCode });
            }
            return stored;
        }, { timeout: 30_000 });
    }
}
