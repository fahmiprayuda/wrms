import { prisma } from '@/lib/prisma';
import { z } from 'zod';

export const createOrUpdateScheduleSchema = z.object({
    returnItemId: z.string().min(1, 'Return Item ID wajib diisi.'),
    scheduledDate: z.coerce.date(),
    destinationType: z.enum(['MERCHANT', 'CUSTOMER', 'SUPPLIER', 'SERVICE_CENTER']),
    destinationName: z.string().min(1, 'Nama tujuan wajib diisi.'),
    notes: z.string().optional().default(''),
});
export type CreateOrUpdateScheduleInput = z.infer<typeof createOrUpdateScheduleSchema>;

export class RlScheduleService {
    /**
     * Cari barang ship-out (sudah melewati disposisi Return to Merchant/Customer)
     * untuk dijadwalkan RL, by RMA number atau SKU. Menyertakan jadwal existing (jika ada).
     */
    static async searchShipOutItems(query: string) {
        const q = query.trim();
        if (!q) return [];

        return await prisma.returnItem.findMany({
            where: {
                packingStatus: { not: 'NOT_APPLICABLE' },
                OR: [
                    { sku: { contains: q, mode: 'insensitive' } },
                    { productName: { contains: q, mode: 'insensitive' } },
                    { returnOrder: { rmaNumber: { contains: q, mode: 'insensitive' } } },
                ],
            },
            take: 20,
            orderBy: { updatedAt: 'desc' },
            include: {
                returnOrder: { select: { id: true, rmaNumber: true, trackingNumber: true } },
                outboundSchedule: true,
            },
        });
    }

    /**
     * Buat atau update jadwal pengeluaran barang (1 ReturnItem = 1 jadwal aktif).
     * Re-schedule (RL mengubah jadwal sebelum barang tiba) -> update entry yang sama, bukan bikin baru.
     */
    static async createOrUpdateSchedule(input: CreateOrUpdateScheduleInput, createdById: string) {
        const validated = createOrUpdateScheduleSchema.parse(input);

        const item = await prisma.returnItem.findUnique({
            where: { id: validated.returnItemId },
        });

        if (!item) {
            throw new Error(`Barang retur dengan ID "${validated.returnItemId}" tidak ditemukan.`);
        }

        return await prisma.outboundSchedule.upsert({
            where: { returnItemId: validated.returnItemId },
            create: {
                returnItemId: validated.returnItemId,
                scheduledDate: validated.scheduledDate,
                destinationType: validated.destinationType,
                destinationName: validated.destinationName,
                notes: validated.notes?.trim() || null,
                createdById,
            },
            update: {
                scheduledDate: validated.scheduledDate,
                destinationType: validated.destinationType,
                destinationName: validated.destinationName,
                notes: validated.notes?.trim() || null,
            },
            include: {
                returnItem: {
                    include: { returnOrder: { select: { rmaNumber: true } } },
                },
            },
        });
    }

    /**
     * Papan jadwal RL, difilter rentang tanggal (dashboard harian).
     */
    static async getScheduleBoard(dateFrom?: Date, dateTo?: Date) {
        const where: Record<string, unknown> = {};

        if (dateFrom || dateTo) {
            where.scheduledDate = {
                ...(dateFrom ? { gte: dateFrom } : {}),
                ...(dateTo ? { lte: dateTo } : {}),
            };
        }

        return await prisma.outboundSchedule.findMany({
            where,
            orderBy: { scheduledDate: 'asc' },
            include: {
                returnItem: {
                    include: {
                        returnOrder: { select: { id: true, rmaNumber: true, trackingNumber: true } },
                    },
                },
                createdBy: { select: { name: true } },
            },
        });
    }

    /**
     * Batalkan jadwal. Hanya boleh kalau item belum direconciliation
     * (NOT_APPLICABLE atau PENDING_SCHEDULE_CHECK). Jadwal yang sudah dipakai
     * untuk MATCHED/RELEASED tidak boleh dihapus begitu saja.
     */
    static async deleteSchedule(returnItemId: string) {
        const item = await prisma.returnItem.findUnique({ where: { id: returnItemId } });

        if (!item) {
            throw new Error(`Barang retur dengan ID "${returnItemId}" tidak ditemukan.`);
        }

        if (!['NOT_APPLICABLE', 'PENDING_SCHEDULE_CHECK'].includes(item.outboundReconciliationStatus)) {
            throw new Error(
                `Jadwal untuk barang "${item.sku}" tidak bisa dihapus karena statusnya sudah "${item.outboundReconciliationStatus}" (sudah dipakai untuk reconciliation).`
            );
        }

        return await prisma.outboundSchedule.delete({ where: { returnItemId } });
    }
}
