/** Tampilan storage per bin dan pelepasan bin staging inbound (Issue #51). */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { releaseBinWithinTx } from '@/services/disposition-execution-service';
import { loadBoxes } from '@/services/sc-box-service';
import { originLabel, originSelect } from '@/lib/package-content';
import { ACTIVE_INSTRUCTION_STATUSES } from '@/lib/rl-instruction';
import { qtySelect } from '@/lib/units';

export class StorageService {
    static async getBins() {
        return await prisma.inventoryBin.findMany({ orderBy: [{ binType: 'asc' }, { code: 'asc' }] });
    }

    static async getBinContents(binId: string) {
        const items = await prisma.returnItem.findMany({
            where: { currentBinId: binId, outboundReleasedAt: null },
            orderBy: { createdAt: 'asc' },
            select: {
                id: true,
                sku: true,
                productName: true,
                ...qtySelect,
                ...originSelect,
                tradeType: true,
                currentGrade: true,
                packingStatus: true,
                scBoxId: true,
                returnOrder: { select: { rmaNumber: true } },
                instructions: { where: { status: { in: ACTIVE_INSTRUCTION_STATUSES } }, select: { ticketNumber: true } },
            },
        });
        const boxes = await loadBoxes(items);
        return items.map((item) => ({ ...item, origin: originLabel(item), box: boxes.get(item.scBoxId ?? '')?.box ?? null }));
    }
}
export type StorageBin = Awaited<ReturnType<typeof StorageService.getBins>>[number];
export type BinItem = Awaited<ReturnType<typeof StorageService.getBinContents>>[number];

/**
 * Barang meninggalkan bin staging inbound begitu diserahkan ke QC.
 * Aman dipanggil berulang: barang yang sudah dilepas tidak ikut terambil lagi.
 */
export async function releaseInboundStagingWithinTx(
    tx: Prisma.TransactionClient,
    where: Prisma.ReturnItemWhereInput,
    performedById: string
) {
    const items = await tx.returnItem.findMany({
        where: { AND: [where, { currentBin: { is: { binType: 'INBOUND_STAGING' } }, outboundReleasedAt: null }] },
        select: { id: true, quantity: true, currentBinId: true, currentBin: { select: { code: true } } },
    });

    let released = 0;
    for (const item of items) {
        // Syarat di klausa update supaya okupansi tidak berkurang dua kali.
        const { count } = await tx.returnItem.updateMany({
            where: { id: item.id, currentBinId: item.currentBinId },
            data: { currentBinId: null },
        });
        if (count === 0) continue;
        await releaseBinWithinTx(tx, item.currentBinId!, item.quantity);
        await tx.auditLog.create({
            data: {
                entityType: 'ReturnItem',
                entityId: item.id,
                action: 'BIN_RELEASED',
                previousState: { binCode: item.currentBin?.code ?? null },
                newState: { binCode: null, reason: 'Sudah diserahkan ke QC' },
                performedById,
            },
        });
        released += 1;
    }
    return released;
}
