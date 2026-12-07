import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { generatePackageCode, generateHandoverManifestNumber } from '@/constants/rma';

export const createPackerHandoverSchema = z.object({
    receivedByPackerId: z.string().min(1, 'Petugas Packer wajib dipilih.'),
    notes: z.string().optional().default(''),
    returnItemIds: z.array(z.string()).min(1, 'Minimal 1 barang yang diserahkan ke Packer.'),
});
export type CreatePackerHandoverInput = z.infer<typeof createPackerHandoverSchema>;

export const recordPackingSchema = z.object({
    returnItemIds: z.array(z.string()).min(1, 'Minimal 1 barang untuk dikemas dalam 1 paket.'),
    notes: z.string().optional().default(''),
});
export type RecordPackingInput = z.infer<typeof recordPackingSchema>;

export class PackerService {
    /**
     * Ambil daftar user aktif untuk dropdown Petugas Packer penerima
     */
    static async getPackerStaff() {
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
     * Ambil barang yang sudah didisposisi ship-out (RETURN_TO_MERCHANT / RETURN_TO_CUSTOMER)
     * tapi belum diserahkan ke tim Packer.
     */
    static async getPendingPackingQueue() {
        return await prisma.returnItem.findMany({
            where: { packingStatus: 'PENDING_PACKING' },
            orderBy: { updatedAt: 'desc' },
            include: {
                returnOrder: {
                    select: { id: true, rmaNumber: true, trackingNumber: true, tradeType: true },
                },
                currentBin: true,
                dispositionActions: {
                    orderBy: { executedAt: 'desc' },
                    take: 1,
                },
            },
        });
    }

    /**
     * Serah terima fisik dari petugas disposisi/QC ke tim Packer.
     * Item TIDAK berubah packingStatus di sini (tetap PENDING_PACKING) —
     * baru berubah jadi READY_TO_PACK saat Packer konfirmasi terima (confirmPackerReceipt).
     */
    static async createPackerHandover(input: CreatePackerHandoverInput, handedOverById: string) {
        const validated = createPackerHandoverSchema.parse(input);
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const packerUser = await tx.user.findUnique({
                where: { id: validated.receivedByPackerId },
                select: { id: true, name: true },
            });

            if (!packerUser) {
                throw new Error('Petugas Packer tidak ditemukan.');
            }

            const items = await tx.returnItem.findMany({
                where: { id: { in: validated.returnItemIds } },
            });

            if (items.length !== validated.returnItemIds.length) {
                throw new Error('Beberapa barang yang dipilih tidak ditemukan.');
            }

            for (const item of items) {
                if (item.packingStatus !== 'PENDING_PACKING') {
                    throw new Error(
                        `Barang "${item.sku}" berstatus packing "${item.packingStatus}", bukan PENDING_PACKING. Tidak bisa diserahkan ke Packer lagi.`
                    );
                }
            }

            const todayStart = new Date(now);
            todayStart.setHours(0, 0, 0, 0);
            const countToday = await tx.packerHandoverManifest.count({
                where: { createdAt: { gte: todayStart } },
            });
            const manifestNumber = generateHandoverManifestNumber('PCK', countToday);

            const manifest = await tx.packerHandoverManifest.create({
                data: {
                    manifestNumber,
                    totalItems: items.length,
                    notes: validated.notes?.trim() || null,
                    handedOverById,
                    receivedByPackerId: packerUser.id,
                    receivedByPackerName: packerUser.name,
                },
            });

            await tx.returnItem.updateMany({
                where: { id: { in: validated.returnItemIds } },
                data: {
                    packerHandoverManifestId: manifest.id,
                    packerHandoverAt: now,
                },
            });

            await tx.auditLog.createMany({
                data: items.map((item) => ({
                    entityType: 'ReturnItem',
                    entityId: item.id,
                    action: 'HANDOVER_TO_PACKER',
                    newState: {
                        manifestNumber,
                        receivedByPackerName: packerUser.name,
                    },
                    performedById: handedOverById,
                })),
            });

            return await tx.packerHandoverManifest.findUnique({
                where: { id: manifest.id },
                include: { returnItems: true },
            });
        });
    }

    /**
     * Petugas Packer mengkonfirmasi sudah menerima fisik barang sesuai manifest.
     */
    static async confirmPackerReceipt(manifestId: string, packerUserId: string) {
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const manifest = await tx.packerHandoverManifest.findUnique({
                where: { id: manifestId },
                include: { returnItems: true },
            });

            if (!manifest) {
                throw new Error('Manifest Packer tidak ditemukan.');
            }

            await tx.packerHandoverManifest.update({
                where: { id: manifest.id },
                data: { packerConfirmedAt: now },
            });

            await tx.returnItem.updateMany({
                where: {
                    packerHandoverManifestId: manifest.id,
                    packerReceivedAt: null,
                },
                data: {
                    packerReceivedAt: now,
                    packerReceivedById: packerUserId,
                    packingStatus: 'READY_TO_PACK',
                },
            });

            return { manifestId: manifest.id, confirmedAt: now.toISOString() };
        });
    }

    /**
     * Ambil barang yang sudah diterima Packer dan siap dikemas.
     */
    static async getReadyToPackQueue() {
        return await prisma.returnItem.findMany({
            where: { packingStatus: 'READY_TO_PACK' },
            orderBy: { packerReceivedAt: 'asc' },
            include: {
                returnOrder: {
                    select: { id: true, rmaNumber: true, trackingNumber: true, tradeType: true },
                },
                packerHandoverManifest: true,
            },
        });
    }

    /**
     * Catat hasil packing. Semua item yang dipilih dalam 1 pemanggilan akan
     * mendapat 1 packageCode yang sama (1 box bisa berisi beberapa item/SKU).
     */
    static async recordPacking(input: RecordPackingInput, packedById: string) {
        const validated = recordPackingSchema.parse(input);
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const items = await tx.returnItem.findMany({
                where: { id: { in: validated.returnItemIds } },
            });

            if (items.length !== validated.returnItemIds.length) {
                throw new Error('Beberapa barang yang dipilih tidak ditemukan.');
            }

            for (const item of items) {
                if (item.packingStatus !== 'READY_TO_PACK') {
                    throw new Error(
                        `Barang "${item.sku}" berstatus packing "${item.packingStatus}", bukan READY_TO_PACK. Tidak bisa dikemas.`
                    );
                }
            }

            const packageCode = generatePackageCode();

            await tx.returnItem.updateMany({
                where: { id: { in: validated.returnItemIds } },
                data: {
                    packedAt: now,
                    packedById,
                    packageCode,
                    packingStatus: 'PACKED',
                },
            });

            await tx.auditLog.createMany({
                data: items.map((item) => ({
                    entityType: 'ReturnItem',
                    entityId: item.id,
                    action: 'ITEM_PACKED',
                    newState: { packageCode },
                    performedById: packedById,
                })),
            });

            return { packageCode, itemCount: validated.returnItemIds.length };
        });
    }

    /**
     * Ambil barang yang sudah dikemas dan belum diserahkan ke tim Outbound.
     * Di-group per packageCode di sisi UI (1 box bisa isi beberapa item).
     */
    static async getPackedQueue() {
        return await prisma.returnItem.findMany({
            where: {
                packingStatus: 'PACKED',
                outboundHandoverManifestId: null,
            },
            orderBy: { packedAt: 'asc' },
            include: {
                returnOrder: {
                    select: { id: true, rmaNumber: true, trackingNumber: true, tradeType: true },
                },
            },
        });
    }
}
