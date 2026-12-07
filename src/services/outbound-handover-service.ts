import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { generateHandoverManifestNumber } from '@/constants/rma';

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

            const todayStart = new Date(now);
            todayStart.setHours(0, 0, 0, 0);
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
     * Konfirmasi fisik diterima tim Outbound. TIDAK ADA logic cross-check RL/HOLD
     * di method ini — itu scope fitur terpisah, jangan diantisipasi di sini.
     */
    static async confirmOutboundReceipt(manifestId: string, outboundUserId: string) {
        const now = new Date();

        const manifest = await prisma.outboundHandoverManifest.findUnique({
            where: { id: manifestId },
        });

        if (!manifest) {
            throw new Error('Manifest Outbound tidak ditemukan.');
        }

        await prisma.outboundHandoverManifest.update({
            where: { id: manifest.id },
            data: { outboundConfirmedAt: now },
        });

        return { manifestId: manifest.id, confirmedAt: now.toISOString() };
    }
}
