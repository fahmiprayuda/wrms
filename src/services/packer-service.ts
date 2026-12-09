import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { generatePackageCode, generateHandoverManifestNumber } from '@/constants/rma';
import { isShipOutDisposition } from '@/constants/rma';
import { summarizePackerManifest } from '@/lib/packer-manifest';
import {
    reserveBinCapacityWithinTx,
    releaseBinCapacityWithinTx,
} from '@/services/disposition-execution-service';

export const createPackerHandoverSchema = z.object({
    receivedByPackerId: z.string().min(1, 'Petugas Packer wajib dipilih.'),
    notes: z.string().optional().default(''),
    returnItemIds: z.array(z.string()).min(1, 'Minimal 1 barang yang diserahkan ke Packer.'),
});
export type CreatePackerHandoverInput = z.infer<typeof createPackerHandoverSchema>;

export const confirmPackerReceiptSchema = z.object({
    manifestId: z.string().min(1, 'manifestId wajib diisi.'),
    /** ID barang yang BENAR-BENAR diterima fisik oleh Packer. Sisanya dianggap shortage. */
    receivedItemIds: z.array(z.string().min(1)),
});
export type ConfirmPackerReceiptInput = z.infer<typeof confirmPackerReceiptSchema>;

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
     * Barang yang sudah diputuskan ship-out di QC (Action Return to MP / Customer) dan
     * MENUNGGU diserahkan fisik dari QC ke Packer. Barang yang sudah masuk manifest
     * (packerHandoverManifestId terisi) TIDAK muncul lagi di sini, supaya tidak bisa
     * diserahkan dua kali.
     */
    static async getPendingPackingQueue() {
        return await prisma.returnItem.findMany({
            where: { packingStatus: 'PENDING_PACKING', packerHandoverManifestId: null },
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
     * Manifest serah terima QC -> Packer yang BELUM divalidasi fisik oleh Packer.
     * Ini antrean kerja sisi Packer (padanan validasi SC untuk jalur non-ship-out).
     */
    static async getIncomingPackerManifests() {
        return await prisma.packerHandoverManifest.findMany({
            where: { packerConfirmedAt: null },
            orderBy: { createdAt: 'asc' },
            take: 50,
            include: {
                handedOverBy: { select: { id: true, name: true } },
                returnItems: {
                    include: {
                        returnOrder: {
                            select: { id: true, rmaNumber: true, trackingNumber: true, tradeType: true },
                        },
                        dispositionActions: {
                            orderBy: { executedAt: 'desc' },
                            take: 1,
                        },
                    },
                },
            },
        });
    }

    /**
     * Manifest QC -> Packer untuk dipantau dari sisi QC (halaman /qc-handover).
     * - waiting : sudah dibuat, belum divalidasi Packer.
     * - history : sudah divalidasi (lengkap atau ada shortage).
     * Read-only: validasi tetap dilakukan Packer di /packer > Manifest Masuk.
     */
    static async getPackerManifestsForQc() {
        const include = {
            handedOverBy: { select: { id: true, name: true } },
            returnItems: {
                include: {
                    returnOrder: {
                        select: { id: true, rmaNumber: true, trackingNumber: true, tradeType: true },
                    },
                    dispositionActions: { orderBy: { executedAt: 'desc' as const }, take: 1 },
                },
            },
        };

        const [waiting, history] = await Promise.all([
            prisma.packerHandoverManifest.findMany({
                where: { packerConfirmedAt: null },
                orderBy: { createdAt: 'asc' },
                take: 50,
                include,
            }),
            prisma.packerHandoverManifest.findMany({
                where: { packerConfirmedAt: { not: null } },
                orderBy: { packerConfirmedAt: 'desc' },
                take: 50,
                include,
            }),
        ]);

        const withSummary = <T extends { totalItems: number; packerConfirmedAt: Date | null; returnItems: unknown[] }>(
            m: T
        ) => ({
            ...m,
            summary: summarizePackerManifest({
                totalItems: m.totalItems,
                packerConfirmedAt: m.packerConfirmedAt,
                attachedItemCount: m.returnItems.length,
            }),
        });

        return {
            waiting: waiting.map(withSummary),
            history: history.map(withSummary),
        };
    }

    /**
     * Serah terima fisik + data dari QC ke tim Packer (membuat manifest).
     * Item tetap PENDING_PACKING di sini. Item baru jadi READY_TO_PACK setelah Packer
     * yang ditunjuk memvalidasi penerimaan fisik lewat confirmPackerReceipt.
     */
    static async createPackerHandover(input: CreatePackerHandoverInput, handedOverById: string) {
        const validated = createPackerHandoverSchema.parse(input);
        const now = new Date();
        const itemIds = Array.from(new Set(validated.returnItemIds));

        return await prisma.$transaction(async (tx) => {
            const packerUser = await tx.user.findUnique({
                where: { id: validated.receivedByPackerId },
                select: { id: true, name: true, isActive: true },
            });

            if (!packerUser || !packerUser.isActive) {
                throw new Error('Petugas Packer tidak ditemukan atau tidak aktif.');
            }

            const items = await tx.returnItem.findMany({
                where: { id: { in: itemIds } },
                include: {
                    dispositionActions: { orderBy: { executedAt: 'desc' }, take: 1 },
                },
            });

            if (items.length !== itemIds.length) {
                throw new Error('Beberapa barang yang dipilih tidak ditemukan.');
            }

            for (const item of items) {
                if (item.packingStatus !== 'PENDING_PACKING') {
                    throw new Error(
                        `Barang "${item.sku}" berstatus packing "${item.packingStatus}", bukan PENDING_PACKING. Tidak bisa diserahkan ke Packer lagi.`
                    );
                }
                if (item.packerHandoverManifestId) {
                    throw new Error(
                        `Barang "${item.sku}" sudah ada di manifest serah terima ke Packer yang belum divalidasi. Tidak bisa diserahkan dua kali.`
                    );
                }
                const lastAction = item.dispositionActions[0]?.actionType;
                if (!lastAction || !isShipOutDisposition(lastAction)) {
                    throw new Error(
                        `Barang "${item.sku}" belum punya keputusan ship-out dari QC. Hanya barang dengan Action QC Return to MP / Customer yang boleh diserahkan ke Packer.`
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
                where: { id: { in: itemIds } },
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
     * Packer memvalidasi penerimaan FISIK sesuai manifest (padanan validasi SC).
     *
     * - Hanya petugas Packer yang ditunjuk di manifest yang boleh mengonfirmasi
     *   (kecuali `allowAnyReceiver`, dipakai untuk SUPER_ADMIN).
     * - Hanya barang di `receivedItemIds` yang jadi READY_TO_PACK. Barang yang tidak
     *   ditandai diterima dilepas dari manifest dan kembali ke antrean serah terima
     *   (shortage), supaya data tidak pernah menyatakan "diterima" untuk barang yang
     *   fisiknya belum ada.
     * - Alokasi bin OUTBOUND_STAGING terjadi di sini, saat fisik benar-benar diterima.
     * - Manifest yang sudah dikonfirmasi tidak bisa dikonfirmasi ulang.
     */
    static async confirmPackerReceipt(
        input: ConfirmPackerReceiptInput,
        packerUserId: string,
        options: { allowAnyReceiver?: boolean } = {}
    ) {
        const validated = confirmPackerReceiptSchema.parse(input);
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const manifest = await tx.packerHandoverManifest.findUnique({
                where: { id: validated.manifestId },
                include: { returnItems: { include: { currentBin: true } } },
            });

            if (!manifest) {
                throw new Error('Manifest Packer tidak ditemukan.');
            }

            if (manifest.packerConfirmedAt) {
                throw new Error(
                    `Manifest ${manifest.manifestNumber} sudah divalidasi Packer sebelumnya.`
                );
            }

            if (!options.allowAnyReceiver && manifest.receivedByPackerId !== packerUserId) {
                throw new Error(
                    'Hanya petugas Packer penerima yang ditunjuk pada manifest ini yang dapat memvalidasi penerimaan fisik.'
                );
            }

            const manifestItemIds = new Set(manifest.returnItems.map((i) => i.id));
            const receivedIds = new Set(validated.receivedItemIds);
            for (const id of receivedIds) {
                if (!manifestItemIds.has(id)) {
                    throw new Error('Ada barang yang dipilih bukan bagian dari manifest ini.');
                }
            }

            const received = manifest.returnItems.filter((i) => receivedIds.has(i.id));
            const missing = manifest.returnItems.filter((i) => !receivedIds.has(i.id));

            for (const item of received) {
                if (item.packingStatus !== 'PENDING_PACKING') {
                    throw new Error(
                        `Barang "${item.sku}" berstatus packing "${item.packingStatus}", bukan PENDING_PACKING.`
                    );
                }

                let stagingBinId = item.currentBinId;
                const alreadyInStaging = item.currentBin?.binType === 'OUTBOUND_STAGING';

                if (!alreadyInStaging) {
                    const bin = await reserveBinCapacityWithinTx(tx, 'OUTBOUND_STAGING', item.quantity);
                    if (!bin) {
                        throw new Error(
                            `Tidak ada bin OUTBOUND_STAGING dengan kapasitas cukup untuk "${item.sku}" ` +
                            `(qty ${item.quantity}). Tambah bin/kapasitas staging outbound, lalu ulangi validasi.`
                        );
                    }
                    if (item.currentBinId) {
                        await releaseBinCapacityWithinTx(tx, item.currentBinId, item.quantity);
                    }
                    stagingBinId = bin.id;
                }

                await tx.returnItem.update({
                    where: { id: item.id },
                    data: {
                        packerReceivedAt: now,
                        packerReceivedById: packerUserId,
                        packingStatus: 'READY_TO_PACK',
                        currentBinId: stagingBinId,
                    },
                });
            }

            if (received.length > 0) {
                await tx.auditLog.createMany({
                    data: received.map((item) => ({
                        entityType: 'ReturnItem',
                        entityId: item.id,
                        action: 'PACKER_RECEIPT_CONFIRMED',
                        newState: { manifestNumber: manifest.manifestNumber },
                        performedById: packerUserId,
                    })),
                });
            }

            if (missing.length > 0) {
                await tx.returnItem.updateMany({
                    where: {
                        id: { in: missing.map((i) => i.id) },
                        packerHandoverManifestId: manifest.id,
                    },
                    data: {
                        packerHandoverManifestId: null,
                        packerHandoverAt: null,
                    },
                });

                await tx.auditLog.createMany({
                    data: missing.map((item) => ({
                        entityType: 'ReturnItem',
                        entityId: item.id,
                        action: 'PACKER_RECEIPT_SHORTAGE',
                        newState: {
                            manifestNumber: manifest.manifestNumber,
                            note: 'Tidak diterima fisik oleh Packer; kembali ke antrean serah terima QC.',
                        },
                        performedById: packerUserId,
                    })),
                });
            }

            const shortageNote =
                missing.length > 0
                    ? `Shortage saat validasi Packer: ${missing.length} dari ${manifest.returnItems.length} item tidak diterima.`
                    : null;

            await tx.packerHandoverManifest.update({
                where: { id: manifest.id },
                data: {
                    packerConfirmedAt: now,
                    notes: [manifest.notes, shortageNote].filter(Boolean).join(' | ') || null,
                },
            });

            return {
                manifestId: manifest.id,
                confirmedAt: now.toISOString(),
                receivedCount: received.length,
                shortageCount: missing.length,
                shortageItemIds: missing.map((i) => i.id),
            };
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
