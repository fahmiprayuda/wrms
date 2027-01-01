import { lockSequence } from '@/lib/sequence-lock';
import { ACTIVE_INSTRUCTION_STATUSES, evaluateOutboundRelease, releasesHold, type InstructionType } from '@/lib/rl-instruction';
import { boxContentsSelect, boxName, rmasOf } from '@/lib/koli';
import { originSelect } from '@/lib/package-content';
import { lockOrdersOfItems } from '@/lib/row-lock';
import { startOfWibDay } from '@/lib/wib';
import { canReceiveInWarehouse, WAREHOUSE_RECEIVER_ROLES } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { generateHandoverManifestNumber } from '@/constants/rma';

/** Bandingkan barang yang diterima Outbound dengan instruksi RL. Tanpa instruksi pengiriman, barangnya di-HOLD. */
async function checkReconciliation(tx: Prisma.TransactionClient, item: { id: string }, manifestNumber: string) {
    const ticket = await tx.rlInstruction.findUnique({ where: { activeKey: item.id } });
    const decision = evaluateOutboundRelease(ticket?.type ?? null);

    if (decision.outcome !== 'OK') {
        const reason = `${decision.reason} (manifest ${manifestNumber})`;
        await tx.returnItem.update({
            where: { id: item.id },
            data: {
                outboundReconciliationStatus: decision.outcome,
                outboundHoldReason: reason,
                outboundHoldAt: new Date(),
            },
        });
        return { returnItemId: item.id, outcome: decision.outcome, reason };
    }

    // Cocok = siap kirim. Barang baru keluar (bin, tiket, status RMA) saat diserahkan ke kurir.
    await tx.returnItem.update({
        where: { id: item.id },
        data: { outboundReconciliationStatus: 'MATCHED', outboundHoldReason: null },
    });
    return { returnItemId: item.id, outcome: 'MATCHED' as const, reason: null as string | null };
}

/**
 * Barang HOLD menjadi Siap Kirim bila tiketnya instruksi pengiriman (Issue #119). Mengembalikan false bila
 * barangnya tidak HOLD atau tiketnya bukan pengiriman. RMA-nya harus sudah dikunci oleh pemanggil.
 */
export async function releaseHoldWithinTx(
    tx: Prisma.TransactionClient,
    item: { id: string; outboundReconciliationStatus: string; outboundHoldReason: string | null },
    ticket: { ticketNumber: string; type: InstructionType },
    userId: string
): Promise<boolean> {
    if (!releasesHold(item.outboundReconciliationStatus, ticket.type)) return false;
    await tx.returnItem.update({
        where: { id: item.id },
        data: { outboundReconciliationStatus: 'RELEASED', outboundHoldReason: null },
    });
    await tx.auditLog.create({
        data: {
            entityType: 'ReturnItem',
            entityId: item.id,
            action: 'OUTBOUND_HOLD_RESOLVED',
            previousState: { outcome: item.outboundReconciliationStatus, reason: item.outboundHoldReason },
            newState: { outcome: 'RELEASED', ticketNumber: ticket.ticketNumber },
            performedById: userId,
        },
    });
    return true;
}

export const createOutboundHandoverSchema = z.object({
    receivedByOutboundId: z.string().min(1, 'Petugas Outbound wajib dipilih.'),
    notes: z.string().optional().default(''),
    returnItemIds: z.array(z.string()).min(1, 'Minimal 1 barang yang diserahkan ke Outbound.'),
});
export type CreateOutboundHandoverInput = z.infer<typeof createOutboundHandoverSchema>;

export class OutboundHandoverService {
    /**
     * Operator dan Warehouse Lead aktif yang bisa dipilih sebagai penerima di Outbound
     */
    static async getOutboundStaff() {
        return await prisma.user.findMany({
            where: { isActive: true, role: { in: WAREHOUSE_RECEIVER_ROLES } },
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
                select: { id: true, name: true, role: true, isActive: true },
            });

            if (!outboundUser?.isActive) {
                throw new Error('Petugas Outbound tidak ditemukan atau tidak aktif.');
            }
            if (!canReceiveInWarehouse(outboundUser.role)) {
                throw new Error('Penerima di Outbound harus Operator atau Warehouse Lead.');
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

            // Koli adalah box fisik: harus diserahkan utuh dan sudah ditimbang.
            const kolis = await tx.koli.findMany({
                where: { code: { in: [...distinctPackageCodes] } },
                include: { items: { select: { id: true, returnOrder: { select: { rmaNumber: true } } } } },
            });
            for (const koli of kolis) {
                const name = boxName(rmasOf(koli.items));
                if (koli.weightKg === null) throw new Error(`${name} belum ditimbang.`);
                if (koli.items.some((i) => !validated.returnItemIds.includes(i.id))) {
                    throw new Error(`${name} harus diserahkan utuh, masih ada isinya yang belum dipilih.`);
                }
            }

            const todayStart = startOfWibDay(now);
            await lockSequence(tx, 'OTB');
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

    /** Manifest dari Packer yang belum dikonfirmasi diterima Outbound. */
    static async getUnconfirmedManifests() {
        return await prisma.outboundHandoverManifest.findMany({
            where: { outboundConfirmedAt: null },
            orderBy: { createdAt: 'asc' },
            include: {
                handedOverBy: { select: { name: true } },
                returnItems: {
                    include: { returnOrder: { select: { rmaNumber: true } }, arrival: originSelect.arrival, koli: boxContentsSelect },
                    orderBy: [{ returnOrder: { rmaNumber: 'asc' } }, { sku: 'asc' }],
                },
            },
        });
    }

    /**
     * Konfirmasi fisik diterima tim Outbound SEKALIGUS perbandingan dengan instruksi RL (Issue #22, ADR-010).
     * Tanpa instruksi -> HOLD_UNSCHEDULED. Instruksinya bukan pengiriman -> HOLD_MISMATCH. Cocok -> MATCHED.
     * HOLD lepas saat RL membuat instruksi kirim (`releaseHoldWithinTx`).
     */
    static async confirmOutboundReceipt(manifestId: string, outboundUserId: string) {
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const manifest = await tx.outboundHandoverManifest.findUnique({
                where: { id: manifestId },
                include: { returnItems: true },
            });
            if (!manifest) throw new Error('Manifest Outbound tidak ditemukan.');

            const { count } = await tx.outboundHandoverManifest.updateMany({
                where: { id: manifest.id, outboundConfirmedAt: null },
                data: { outboundConfirmedAt: now },
            });
            if (count === 0) throw new Error(`Manifest ${manifest.manifestNumber} sudah dikonfirmasi.`);

            // Tiket yang dibuat RL di saat yang sama harus terbaca di sini, atau melepas HOLD-nya setelah ini (Issue #119).
            await lockOrdersOfItems(tx, manifest.returnItems.map((i) => i.id));
            const results = [];
            for (const item of manifest.returnItems) {
                results.push(await checkReconciliation(tx, item, manifest.manifestNumber));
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
        }, { timeout: 30_000 }); // Bisa menunggu upload instruksi RL yang sedang mengunci RMA yang sama.
    }

    /**
     * Lepas manual untuk barang yang instruksi kirimnya sudah ada tetapi masih HOLD. Hanya terjadi pada barang
     * yang di-HOLD sebelum Issue #119, karena sejak itu HOLD lepas saat instruksinya dibuat.
     */
    static async resolveOutboundHold(returnItemId: string, outboundUserId: string) {
        return await prisma.$transaction(async (tx) => {
            await lockOrdersOfItems(tx, [returnItemId]);
            const item = await tx.returnItem.findUnique({ where: { id: returnItemId } });
            if (!item) {
                throw new Error(`Barang retur dengan ID "${returnItemId}" tidak ditemukan.`);
            }

            if (!['HOLD_UNSCHEDULED', 'HOLD_MISMATCH'].includes(item.outboundReconciliationStatus)) {
                throw new Error(
                    `Barang "${item.sku}" berstatus "${item.outboundReconciliationStatus}", bukan HOLD. Tidak ada yang perlu diresolusi.`
                );
            }

            const ticket = await tx.rlInstruction.findUnique({ where: { activeKey: item.id } });
            if (!ticket || !(await releaseHoldWithinTx(tx, item, ticket, outboundUserId))) {
                throw new Error(`Barang "${item.sku}" masih HOLD: ${evaluateOutboundRelease(ticket?.type ?? null).reason}`);
            }
            return { returnItemId: item.id, outcome: 'RELEASED' as const };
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
                arrival: originSelect.arrival,
                instructions: { where: { status: { in: ACTIVE_INSTRUCTION_STATUSES } }, select: { type: true, createdAt: true } },
            },
        });
    }
}
