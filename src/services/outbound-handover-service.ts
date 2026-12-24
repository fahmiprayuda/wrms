import { releaseBinCapacityWithinTx } from '@/services/disposition-execution-service';
import { evaluateOutboundRelease } from '@/lib/rl-instruction';
import { startOfWibDay } from '@/lib/wib';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { generateHandoverManifestNumber } from '@/constants/rma';

/**
 * Cek reconciliation 1 ReturnItem terhadap jadwal RL (OutboundSchedule), dan
 * tulis hasilnya (MATCHED/RELEASED atau HOLD_UNSCHEDULED/HOLD_MISMATCH) ke DB.
 * Diekstrak jadi function bersama (Issue #22 ADR-010) supaya dipakai ulang oleh
 * confirmOutboundReceipt (pertama kali) dan resolveOutboundHold (setelah RL susul jadwal).
 *
 * `released` menandakan apakah ini pelepasan pertama kali (confirmOutboundReceipt)
 * atau resolusi dari HOLD (resolveOutboundHold) — keduanya pakai status MATCHED/RELEASED
 * yang sama sesuai ADR-011, hanya actor & titik panggilnya beda.
 */
async function checkReconciliation(
    tx: Prisma.TransactionClient,
    item: { id: string; sku: string; currentBinId: string | null },
    outboundUserId: string,
    successStatus: 'MATCHED' | 'RELEASED',
    manifestNumberForContext?: string
) {
    const now = new Date();

    const ticket = await tx.rlInstruction.findUnique({
        where: { activeKey: item.id },
    });
    const decision = evaluateOutboundRelease(ticket?.type ?? null);

    if (decision.outcome !== 'OK') {
        const reason = manifestNumberForContext
            ? `${decision.reason} (manifest ${manifestNumberForContext})`
            : decision.reason;
        await tx.returnItem.update({
            where: { id: item.id },
            data: {
                outboundReconciliationStatus: decision.outcome,
                outboundHoldReason: reason,
                outboundHoldAt: now,
            },
        });
        return { returnItemId: item.id, outcome: decision.outcome, reason };
    }

    await tx.rlInstruction.update({
        where: { id: ticket!.id },
        data: { status: 'DONE', activeKey: null, closedById: outboundUserId, closedAt: now },
    });
    await tx.auditLog.create({
        data: {
            entityType: 'ReturnItem',
            entityId: item.id,
            action: 'RL_INSTRUCTION_DONE',
            newState: { ticketNumber: ticket!.ticketNumber },
            performedById: outboundUserId,
        },
    });

    await tx.returnItem.update({
        where: { id: item.id },
        data: {
            outboundReconciliationStatus: successStatus,
            outboundHoldReason: null,
            outboundReleasedAt: now,
            outboundReleasedById: outboundUserId,
            currentBinId: null,
        },
    });
    // Barang keluar dari gudang return: stok bin harus ikut berkurang.
    const released = await tx.returnItem.findUnique({ where: { id: item.id }, select: { quantity: true } });
    if (item.currentBinId && released) {
        await releaseBinCapacityWithinTx(tx, item.currentBinId, released.quantity);
    }

    await settleShipOutOrderIfComplete(tx, item.id, outboundUserId);
    return { returnItemId: item.id, outcome: successStatus, reason: null as string | null };
}

/**
 * Order ship-out baru dianggap SETTLED setelah SEMUA barangnya benar-benar dilepas Outbound
 * (rekonsiliasi MATCHED/RELEASED), bukan saat keputusan di QC. Order campuran yang masih punya
 * barang jalur Stock Control (packingStatus NOT_APPLICABLE) diselesaikan oleh jalur SC.
 */
async function settleShipOutOrderIfComplete(
    tx: Prisma.TransactionClient,
    returnItemId: string,
    userId: string
) {
    const item = await tx.returnItem.findUnique({
        where: { id: returnItemId },
        select: { returnOrderId: true },
    });
    if (!item) return;

    const order = await tx.returnOrder.findUnique({
        where: { id: item.returnOrderId },
        select: {
            id: true,
            status: true,
            returnItems: { select: { packingStatus: true, outboundReconciliationStatus: true } },
        },
    });
    if (!order) return;
    if (order.status !== 'GRADED' && order.status !== 'DISPOSITION_PENDING') return;

    const allReleased = order.returnItems.every(
        (i) =>
            i.packingStatus !== 'NOT_APPLICABLE' &&
            (i.outboundReconciliationStatus === 'MATCHED' || i.outboundReconciliationStatus === 'RELEASED')
    );
    if (!allReleased) return;

    await tx.returnOrder.update({ where: { id: order.id }, data: { status: 'SETTLED' } });
    await tx.auditLog.create({
        data: {
            entityType: 'ReturnOrder',
            entityId: order.id,
            action: 'STATUS_CHANGE',
            previousState: { rmaStatus: order.status },
            newState: { rmaStatus: 'SETTLED', reason: 'Semua barang ship-out dilepas Outbound' },
            performedById: userId,
        },
    });
}

export const createOutboundHandoverSchema = z.object({
    receivedByOutboundId: z.string().min(1, 'Petugas Outbound wajib dipilih.'),
    notes: z.string().optional().default(''),
    returnItemIds: z.array(z.string()).min(1, 'Minimal 1 barang yang diserahkan ke Outbound.'),
});
export type CreateOutboundHandoverInput = z.infer<typeof createOutboundHandoverSchema>;

export class OutboundHandoverService {
    /**
     * Ambil daftar user aktif untuk dropdown Petugas Outbound penerima
     */
    static async getOutboundStaff() {
        return await prisma.user.findMany({
            where: { isActive: true },
            orderBy: { name: 'asc' },
            select: {
                id: true,
                name: true,
                email: true,
                role: true,
            },
        });
    }

    /**
     * Serah terima barang yang sudah dikemas (Packer -> Outbound).
     * NB: method ini SENGAJA tidak melakukan cross-check jadwal RL atau logic HOLD —
     * itu scope fitur terpisah (lihat Modul RL & Outbound Reconciliation).
     */
    static async createOutboundHandover(input: CreateOutboundHandoverInput, handedOverById: string) {
        const validated = createOutboundHandoverSchema.parse(input);
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const outboundUser = await tx.user.findUnique({
                where: { id: validated.receivedByOutboundId },
                select: { id: true, name: true },
            });

            if (!outboundUser) {
                throw new Error('Petugas Outbound tidak ditemukan.');
            }

            const items = await tx.returnItem.findMany({
                where: { id: { in: validated.returnItemIds } },
            });

            if (items.length !== validated.returnItemIds.length) {
                throw new Error('Beberapa barang yang dipilih tidak ditemukan.');
            }

            for (const item of items) {
                if (item.packingStatus !== 'PACKED') {
                    throw new Error(
                        `Barang "${item.sku}" berstatus packing "${item.packingStatus}", bukan PACKED. Tidak bisa diserahkan ke Outbound.`
                    );
                }
            }

            const distinctPackageCodes = new Set(
                items.map((item) => item.packageCode).filter((code): code is string => Boolean(code))
            );

            const todayStart = startOfWibDay(now);
            const countToday = await tx.outboundHandoverManifest.count({
                where: { createdAt: { gte: todayStart } },
            });
            const manifestNumber = generateHandoverManifestNumber('OTB', countToday);

            const manifest = await tx.outboundHandoverManifest.create({
                data: {
                    manifestNumber,
                    totalPackages: distinctPackageCodes.size,
                    totalItems: items.length,
                    notes: validated.notes?.trim() || null,
                    handedOverById,
                    receivedByOutboundId: outboundUser.id,
                    receivedByOutboundName: outboundUser.name,
                },
            });

            await tx.returnItem.updateMany({
                where: { id: { in: validated.returnItemIds } },
                data: {
                    outboundHandoverManifestId: manifest.id,
                    outboundHandoverAt: now,
                    packingStatus: 'HANDED_TO_OUTBOUND',
                    outboundReconciliationStatus: 'PENDING_SCHEDULE_CHECK',
                },
            });

            await tx.auditLog.createMany({
                data: items.map((item) => ({
                    entityType: 'ReturnItem',
                    entityId: item.id,
                    action: 'HANDOVER_TO_OUTBOUND',
                    newState: { manifestNumber, receivedByOutboundName: outboundUser.name },
                    performedById: handedOverById,
                })),
            });

            return await tx.outboundHandoverManifest.findUnique({
                where: { id: manifest.id },
                include: { returnItems: true },
            });
        });
    }

    /**
     * Konfirmasi fisik diterima tim Outbound SEKALIGUS reconciliation penuh terhadap
     * jadwal RL (Issue #22, ADR-010). Item tanpa jadwal -> HOLD_UNSCHEDULED. Item dengan
     * jadwal tapi destinationType tidak cocok disposisi -> HOLD_MISMATCH. Item yang cocok -> MATCHED.
     */
    static async confirmOutboundReceipt(manifestId: string, outboundUserId: string) {
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const manifest = await tx.outboundHandoverManifest.findUnique({
                where: { id: manifestId },
                include: { returnItems: true },
            });
            if (!manifest) throw new Error('Manifest Outbound tidak ditemukan.');

            await tx.outboundHandoverManifest.update({
                where: { id: manifest.id },
                data: { outboundConfirmedAt: now },
            });

            const results = [];
            for (const item of manifest.returnItems) {
                const result = await checkReconciliation(tx, item, outboundUserId, 'MATCHED', manifest.manifestNumber);
                results.push(result);
            }

            await tx.auditLog.create({
                data: {
                    entityType: 'OutboundHandoverManifest',
                    entityId: manifest.id,
                    action: 'OUTBOUND_RECONCILIATION_COMPLETED',
                    newState: { results },
                    performedById: outboundUserId,
                },
            });

            return { manifestId: manifest.id, confirmedAt: now.toISOString(), results };
        });
    }

    /**
     * Resolusi item yang tadinya HOLD_UNSCHEDULED/HOLD_MISMATCH (misal setelah RL
     * menyusulkan jadwal yang kelupaan). Kalau sekarang cocok -> RELEASED.
     * Kalau MASIH tidak cocok -> throw Error, TETAP HOLD.
     */
    static async resolveOutboundHold(returnItemId: string, outboundUserId: string) {
        return await prisma.$transaction(async (tx) => {
            const item = await tx.returnItem.findUnique({ where: { id: returnItemId } });
            if (!item) {
                throw new Error(`Barang retur dengan ID "${returnItemId}" tidak ditemukan.`);
            }

            if (!['HOLD_UNSCHEDULED', 'HOLD_MISMATCH'].includes(item.outboundReconciliationStatus)) {
                throw new Error(
                    `Barang "${item.sku}" berstatus "${item.outboundReconciliationStatus}", bukan HOLD. Tidak ada yang perlu diresolusi.`
                );
            }

            const result = await checkReconciliation(tx, item, outboundUserId, 'RELEASED');

            if (result.outcome !== 'RELEASED') {
                throw new Error(
                    `Barang "${item.sku}" masih "${result.outcome}" — instruksi RL belum sesuai. Tidak bisa dirilis.`
                );
            }

            await tx.auditLog.create({
                data: {
                    entityType: 'ReturnItem',
                    entityId: item.id,
                    action: 'OUTBOUND_HOLD_RESOLVED',
                    newState: { outcome: result.outcome },
                    performedById: outboundUserId,
                },
            });

            return result;
        });
    }

    /**
     * Ambil semua barang yang sedang di-HOLD (HOLD_UNSCHEDULED / HOLD_MISMATCH)
     */
    static async getOutboundHolds() {
        return await prisma.returnItem.findMany({
            where: { outboundReconciliationStatus: { in: ['HOLD_UNSCHEDULED', 'HOLD_MISMATCH'] } },
            orderBy: { outboundHoldAt: 'asc' },
            include: {
                returnOrder: { select: { id: true, rmaNumber: true, trackingNumber: true } },
            },
        });
    }
}
