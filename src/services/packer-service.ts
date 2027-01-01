import { lockSequence } from '@/lib/sequence-lock';
import { isShippingType } from '@/lib/rl-instruction';
import { MAX_WEIGHT_KG } from '@/constants/koli';
import { boxContentsSelect, koliMixReason, rmasOf } from '@/lib/koli';
import { originSelect } from '@/lib/package-content';
import { shipOutInclude, shipOutTarget, toKoliItem } from '@/lib/ship-out';
import type { Prisma } from '@prisma/client';
import { startOfWibDay } from '@/lib/wib';
import { canReceiveInWarehouse, WAREHOUSE_RECEIVER_ROLES } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { leaveBoxWithinTx, loadBoxes } from '@/services/sc-box-service';
import { leaveStockControlWithinTx } from '@/services/stock-control-service';
import { lockOrdersOfItems } from '@/lib/row-lock';
import { z } from 'zod';
import { generatePackageCode, generateHandoverManifestNumber } from '@/constants/rma';
import { isShipOutDisposition } from '@/constants/rma';
import { summarizePackerManifest } from '@/lib/packer-manifest';
import { BLOCKING_INVESTIGATION_STATUSES, openInvestigationWithinTx } from '@/services/investigation-service';
import {
    occupyBinOfTypeWithinTx,
    releaseBinWithinTx,
} from '@/services/disposition-execution-service';

export const createPackerHandoverSchema = z.object({
    receivedByPackerId: z.string().min(1, 'Petugas Packer wajib dipilih.'),
    notes: z.string().optional().default(''),
    returnItemIds: z.array(z.string()).min(1, 'Minimal 1 barang yang diserahkan ke Packer.'),
});
export type CreatePackerHandoverInput = z.infer<typeof createPackerHandoverSchema>;

export const processPackerReceiptSchema = z
    .object({
        manifestId: z.string().min(1, 'manifestId wajib diisi.'),
        /** Barang yang fisiknya BENAR-BENAR diterima Packer (boleh sebagian / parsial). */
        receiveItemIds: z.array(z.string().min(1)).default([]),
        /** Barang "Actual fisik tidak diterima" -> dikembalikan ke antrean serah terima QC. */
        returnToQcItemIds: z.array(z.string().min(1)).default([]),
        returnNotes: z.string().trim().max(500, 'Catatan maksimal 500 karakter.').optional(),
    })
    .refine((v) => v.receiveItemIds.length + v.returnToQcItemIds.length > 0, {
        message: 'Pilih minimal 1 barang untuk diterima atau dikembalikan ke QC.',
        path: ['receiveItemIds'],
    })
    .refine((v) => v.returnToQcItemIds.length === 0 || (v.returnNotes?.length ?? 0) >= 5, {
        message: 'Catatan wajib diisi (minimal 5 karakter) saat mengembalikan barang ke QC, sebagai bahan investigasi.',
        path: ['returnNotes'],
    })
    .refine((v) => !v.receiveItemIds.some((id) => v.returnToQcItemIds.includes(id)), {
        message: 'Satu barang tidak boleh sekaligus diterima dan dikembalikan ke QC.',
        path: ['returnToQcItemIds'],
    });
export type ProcessPackerReceiptInput = z.input<typeof processPackerReceiptSchema>;

const weightKg = z.coerce
    .number({ error: 'Berat koli wajib diisi.' })
    .positive('Berat koli harus lebih dari 0 kg.')
    .max(MAX_WEIGHT_KG, `Berat koli maksimal ${MAX_WEIGHT_KG} kg.`);

export const recordPackingSchema = z.object({
    returnItemIds: z.array(z.string()).min(1, 'Minimal 1 barang untuk dikemas dalam 1 paket.'),
    weightKg,
    notes: z.string().optional().default(''),
});
export const weighKoliSchema = z.object({ packageCode: z.string().min(1), weightKg });
export type RecordPackingInput = z.infer<typeof recordPackingSchema>;

/**
 * Inti pembuatan manifest QC/SC -> Packer, supaya bisa dipakai dalam transaksi lain. Barang yang masih tercatat di
 * Stock Control keluar dari Rekap di sini, dari jalur mana pun datangnya (Issue #133).
 */
export async function createPackerHandoverWithinTx(
    tx: Prisma.TransactionClient,
    validated: CreatePackerHandoverInput,
    handedOverById: string,
    itemIds: string[],
    now: Date,
    picOutId: string = handedOverById
) {
            const packerUser = await tx.user.findUnique({
                where: { id: validated.receivedByPackerId },
                select: { id: true, name: true, role: true, isActive: true },
            });

            if (!packerUser || !packerUser.isActive) {
                throw new Error('Petugas Packer tidak ditemukan atau tidak aktif.');
            }
            if (!canReceiveInWarehouse(packerUser.role)) {
                throw new Error('Penerima di Packer harus Operator atau Warehouse Lead.');
            }

            await lockOrdersOfItems(tx, itemIds);
            const items = await tx.returnItem.findMany({
                where: { id: { in: itemIds } },
                include: {
                    ...shipOutInclude,
                    investigations: {
                        where: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } },
                        select: { status: true },
                    },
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
                if (item.investigations.length > 0) {
                    throw new Error(
                        `Barang "${item.sku}" sedang/sudah diinvestigasi (${item.investigations[0].status}). ` +
                        'Selesaikan investigasinya di room Investigasi sebelum diserahkan ke Packer.'
                    );
                }
                const lastAction = item.dispositionActions[0]?.actionType;
                const hasShippingTicket = item.instructions.some((t) => t.status === 'IN_PROGRESS' && isShippingType(t.type));
                if (!hasShippingTicket && (!lastAction || !isShipOutDisposition(lastAction))) {
                    throw new Error(
                        `Barang "${item.sku}" belum punya keputusan ship-out dari QC. Hanya barang dengan Action QC Return to MP / Customer yang boleh diserahkan ke Packer.`
                    );
                }
            }

            const todayStart = startOfWibDay(now);
            await lockSequence(tx, 'PCK');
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

            for (const item of items) {
                // Pasti ada: barang tanpa tiket kirim dan tanpa keputusan kirim sudah ditolak di atas.
                const target = shipOutTarget(item)!;
                await leaveStockControlWithinTx(tx, item.id, { reason: target.type, detail: target.name, picId: picOutId, at: now });
            }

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
}

export class PackerService {
    /**
     * Operator dan Warehouse Lead aktif yang bisa dipilih sebagai penerima di Packer
     */
    static async getPackerStaff() {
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
     * Barang yang sudah diputuskan ship-out di QC (Action Return to MP / Customer) dan
     * MENUNGGU diserahkan fisik dari QC ke Packer. Barang yang sudah masuk manifest
     * (packerHandoverManifestId terisi) TIDAK muncul lagi di sini, supaya tidak bisa
     * diserahkan dua kali.
     */
    static async getPendingPackingQueue() {
        return await prisma.returnItem.findMany({
            where: {
                packingStatus: 'PENDING_PACKING',
                packerHandoverManifestId: null,
                // Barang yang sedang/sudah diinvestigasi (OPEN, PENDING_BAC, CLOSED_LOST) tidak boleh diserahkan.
                investigations: { none: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } } },
            },
            orderBy: { updatedAt: 'desc' },
            include: {
                returnOrder: {
                    select: { id: true, rmaNumber: true, trackingNumber: true, tradeType: true },
                },
                arrival: originSelect.arrival,
                currentBin: true,
                dispositionActions: {
                    orderBy: { executedAt: 'desc' },
                    take: 1,
                },
                // Barang yang pernah dikembalikan Packer menunggu lagi sejak investigasinya selesai.
                investigations: { orderBy: { openedAt: 'desc' }, take: 1, select: { resolvedAt: true } },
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
            include: {
                handedOverBy: { select: { id: true, name: true } },
                returnItems: {
                    include: {
                        returnOrder: {
                            select: { id: true, rmaNumber: true, trackingNumber: true, tradeType: true },
                        },
                        arrival: originSelect.arrival,
                        ...shipOutInclude,
                    },
                },
            },
        });
    }

    /**
     * Manifest QC -> Packer untuk dipantau dari sisi QC (halaman /qc-handover).
     * - waiting : manifest masih terbuka (belum ada yang diproses, atau baru diterima sebagian).
     * - history : manifest selesai diproses (lengkap, atau ada barang dikembalikan ke QC).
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
                    arrival: originSelect.arrival,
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

        const withSummary = <
            T extends {
                totalItems: number;
                packerConfirmedAt: Date | null;
                returnItems: Array<{ packerReceivedAt: Date | null }>;
            },
        >(
            m: T
        ) => ({
            ...m,
            summary: summarizePackerManifest({
                totalItems: m.totalItems,
                packerConfirmedAt: m.packerConfirmedAt,
                attachedItemCount: m.returnItems.length,
                receivedAttachedCount: m.returnItems.filter((i) => !!i.packerReceivedAt).length,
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
     * yang ditunjuk memproses penerimaan fisik lewat processPackerReceipt.
     */
    static async createPackerHandover(input: CreatePackerHandoverInput, handedOverById: string) {
        const validated = createPackerHandoverSchema.parse(input);
        const now = new Date();
        const itemIds = Array.from(new Set(validated.returnItemIds));

        return await prisma.$transaction((tx) => createPackerHandoverWithinTx(tx, validated, handedOverById, itemIds, now));
    }

    /**
     * Packer memproses penerimaan FISIK pada sebuah manifest, secara PARSIAL
     * (seperti QC menerima barang dari Inbound).
     *
     * - `receiveItemIds`    : barang yang fisiknya sudah ada -> READY_TO_PACK + alokasi bin
     *                         OUTBOUND_STAGING (di sini, saat fisik benar-benar diterima).
     * - `returnToQcItemIds` : aksi "Actual fisik tidak diterima, kembalikan ke QC" -> barang
     *                         dilepas dari manifest dan masuk room INVESTIGASI di sisi QC
     *                         (catatan wajib). Barang baru bisa diserahkan lagi setelah QC
     *                         menyelesaikan investigasinya.
     * - Barang yang tidak dipilih TETAP pending di manifest (tidak otomatis dikembalikan ke QC)
     *   dan bisa diproses di kesempatan berikutnya.
     * - Manifest otomatis ditutup (packerConfirmedAt) saat tidak ada lagi barang pending.
     * - Hanya petugas Packer yang ditunjuk (atau SUPER_ADMIN via `allowAnyReceiver`) yang boleh.
     */
    static async processPackerReceipt(
        input: ProcessPackerReceiptInput,
        packerUserId: string,
        options: { allowAnyReceiver?: boolean } = {}
    ) {
        const validated = processPackerReceiptSchema.parse(input);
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
                    `Manifest ${manifest.manifestNumber} sudah selesai diproses Packer sebelumnya.`
                );
            }

            if (!options.allowAnyReceiver && manifest.receivedByPackerId !== packerUserId) {
                throw new Error(
                    'Hanya petugas Packer penerima yang ditunjuk pada manifest ini yang dapat memproses penerimaan fisik.'
                );
            }

            const itemById = new Map(manifest.returnItems.map((i) => [i.id, i]));
            const isPending = (i: (typeof manifest.returnItems)[number]) =>
                i.packingStatus === 'PENDING_PACKING' && !i.packerReceivedAt;

            for (const id of [...validated.receiveItemIds, ...validated.returnToQcItemIds]) {
                const item = itemById.get(id);
                if (!item) {
                    throw new Error('Ada barang yang dipilih bukan bagian dari manifest ini.');
                }
                if (!isPending(item)) {
                    throw new Error(
                        `Barang "${item.sku}" sudah diproses sebelumnya (status packing "${item.packingStatus}").`
                    );
                }
            }

            const toReceive = validated.receiveItemIds.map((id) => itemById.get(id)!);
            const toReturn = validated.returnToQcItemIds.map((id) => itemById.get(id)!);

            // 1) Terima fisik (parsial)
            for (const item of toReceive) {
                let stagingBinId = item.currentBinId;
                const alreadyInStaging = item.currentBin?.binType === 'OUTBOUND_STAGING';

                if (!alreadyInStaging) {
                    const bin = await occupyBinOfTypeWithinTx(tx, 'OUTBOUND_STAGING', item.quantity);
                    if (!bin) {
                        throw new Error(
                            `Belum ada bin Outbound Staging untuk "${item.sku}". Tambahkan di Storage Config, lalu ulangi.`
                        );
                    }
                    if (item.currentBinId) {
                        await releaseBinWithinTx(tx, item.currentBinId, item.quantity);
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

            if (toReceive.length > 0) {
                await tx.auditLog.createMany({
                    data: toReceive.map((item) => ({
                        entityType: 'ReturnItem',
                        entityId: item.id,
                        action: 'PACKER_RECEIPT_CONFIRMED',
                        newState: { manifestNumber: manifest.manifestNumber },
                        performedById: packerUserId,
                    })),
                });
            }

            // 2) "Actual fisik tidak diterima" -> kembalikan ke antrean serah terima QC
            if (toReturn.length > 0) {
                await leaveBoxWithinTx(tx, toReturn.map((i) => i.id));
                await tx.returnItem.updateMany({
                    where: {
                        id: { in: toReturn.map((i) => i.id) },
                        packerHandoverManifestId: manifest.id,
                    },
                    data: {
                        packerHandoverManifestId: null,
                        packerHandoverAt: null,
                    },
                });

                await tx.auditLog.createMany({
                    data: toReturn.map((item) => ({
                        entityType: 'ReturnItem',
                        entityId: item.id,
                        action: 'PACKER_RETURNED_TO_QC',
                        newState: {
                            manifestNumber: manifest.manifestNumber,
                            reason: validated.returnNotes || 'Actual fisik tidak diterima Packer',
                        },
                        performedById: packerUserId,
                    })),
                });

                // Barang masuk room Investigasi (QC menelusuri: ketinggalan / salah input / hilang)
                for (const item of toReturn) {
                    await openInvestigationWithinTx(tx, {
                        returnItemId: item.id,
                        source: 'PACKER',
                        packerManifest: manifest,
                        notes: validated.returnNotes as string,
                        openedById: packerUserId,
                    });
                }
            }

            // 3) Tutup manifest otomatis kalau tidak ada lagi barang pending
            const touched = new Set([...validated.receiveItemIds, ...validated.returnToQcItemIds]);
            const stillPending = manifest.returnItems.filter((i) => isPending(i) && !touched.has(i.id)).length;
            const attachedAfter = manifest.returnItems.length - toReturn.length;
            const returnedTotal = Math.max(0, manifest.totalItems - attachedAfter);
            const receivedTotal = manifest.returnItems.filter((i) => !!i.packerReceivedAt).length + toReceive.length;

            const manifestClosed = stillPending === 0;
            if (manifestClosed) {
                const closeNote =
                    returnedTotal > 0
                        ? `Selesai: ${receivedTotal} item diterima, ${returnedTotal} item dikembalikan ke QC (fisik tidak diterima).`
                        : null;

                await tx.packerHandoverManifest.update({
                    where: { id: manifest.id },
                    data: {
                        packerConfirmedAt: now,
                        notes: [manifest.notes, closeNote].filter(Boolean).join(' | ') || null,
                    },
                });
            }

            return {
                manifestId: manifest.id,
                manifestNumber: manifest.manifestNumber,
                receivedCount: toReceive.length,
                returnedCount: toReturn.length,
                pendingCount: stillPending,
                manifestClosed,
                confirmedAt: manifestClosed ? now.toISOString() : null,
            };
        });
    }

    /**
     * Ambil barang yang sudah diterima Packer dan siap dikemas.
     */
    static async getReadyToPackQueue() {
        const items = await prisma.returnItem.findMany({
            where: { packingStatus: 'READY_TO_PACK' },
            orderBy: { packerReceivedAt: 'asc' },
            include: {
                returnOrder: {
                    select: { id: true, rmaNumber: true, trackingNumber: true, tradeType: true },
                },
                arrival: originSelect.arrival,
                ...shipOutInclude,
            },
        });
        const boxes = await loadBoxes(items);
        return items.map((item) => ({ ...item, box: boxes.get(item.scBoxId ?? '')?.box ?? null }));
    }

    /**
     * Catat hasil packing. Semua item yang dipilih dalam 1 pemanggilan akan
     * mendapat 1 packageCode yang sama (1 box bisa berisi beberapa RMA, lihat koliMixReason).
     */
    static async recordPacking(input: RecordPackingInput, packedById: string) {
        const validated = recordPackingSchema.parse(input);
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const items = await tx.returnItem.findMany({
                where: { id: { in: validated.returnItemIds } },
                include: {
                    returnOrder: { select: { rmaNumber: true, senderName: true } },
                    ...shipOutInclude,
                },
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

            const mixReason = koliMixReason(items.map(toKoliItem));
            if (mixReason) throw new Error(mixReason);

            const packageCode = generatePackageCode();
            await tx.koli.create({
                data: { code: packageCode, weightKg: validated.weightKg, weighedById: packedById, weighedAt: now },
            });

            const { count } = await tx.returnItem.updateMany({
                where: { id: { in: validated.returnItemIds }, packingStatus: 'READY_TO_PACK' },
                data: {
                    packedAt: now,
                    packedById,
                    packageCode,
                    packingStatus: 'PACKED',
                },
            });
            // Mulai di sini isi box mengikuti hasil packing.
            await leaveBoxWithinTx(tx, validated.returnItemIds);
            if (count !== validated.returnItemIds.length) {
                throw new Error('Status barang sudah berubah. Muat ulang halaman.');
            }

            const rmaNumbers = rmasOf(items);
            await tx.auditLog.createMany({
                data: items.map((item) => ({
                    entityType: 'ReturnItem',
                    entityId: item.id,
                    action: 'ITEM_PACKED',
                    newState: { boxRmaNumbers: rmaNumbers, weightKg: validated.weightKg },
                    performedById: packedById,
                })),
            });

            return { rmaNumbers, itemCount: validated.returnItemIds.length };
        });
    }

    /** Timbang box lama yang dikemas sebelum berat dicatat. */
    static async weighKoli(input: z.input<typeof weighKoliSchema>, userId: string) {
        const validated = weighKoliSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            const { count } = await tx.koli.updateMany({
                where: { code: validated.packageCode, weightKg: null, courierManifestId: null },
                data: { weightKg: validated.weightKg, weighedById: userId, weighedAt: new Date() },
            });
            if (count === 0) throw new Error('Koli tidak ditemukan atau sudah ditimbang.');

            const items = await tx.returnItem.findMany({
                where: { packageCode: validated.packageCode },
                select: { id: true, returnOrder: { select: { rmaNumber: true } } },
            });
            const rmaNumbers = rmasOf(items);
            await tx.auditLog.createMany({
                data: items.map((item) => ({
                    entityType: 'ReturnItem',
                    entityId: item.id,
                    action: 'KOLI_WEIGHED',
                    newState: { boxRmaNumbers: rmaNumbers, weightKg: validated.weightKg },
                    performedById: userId,
                })),
            });
            return { rmaNumbers, weightKg: validated.weightKg };
        });
    }

    /**
     * Ambil barang yang sudah dikemas dan belum diserahkan ke tim Outbound.
     * Dikelompokkan per box di sisi UI dengan `groupBoxes`.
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
                arrival: originSelect.arrival,
                koli: boxContentsSelect,
                ...shipOutInclude,
            },
        });
    }
}
