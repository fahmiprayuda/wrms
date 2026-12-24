/** Serah terima Outbound -> Kurir: titik barang benar-benar keluar dari gudang return (Issue #47). */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { generateHandoverManifestNumber } from '@/constants/rma';
import { startOfWibDay } from '@/lib/wib';
import { koliMixReason, resolveAwbs, sameText, type KoliItem } from '@/lib/koli';
import { ACTIVE_INSTRUCTION_STATUSES, isShippingType } from '@/lib/rl-instruction';
import { releaseBinCapacityWithinTx } from '@/services/disposition-execution-service';

type Tx = Prisma.TransactionClient;

export const courierHandoverSchema = z.object({
    logisticsPartner: z.string().trim().min(1, 'Logistik wajib diisi.').max(100),
    courierName: z.string().trim().min(1, 'Nama kurir / penerima wajib diisi.').max(100),
    packageCodes: z.array(z.string().min(1)).min(1, 'Pilih minimal 1 koli.').max(200),
    /** AWB per No RMA, hanya dipakai bila instruksi RL belum mengisinya. */
    awbs: z.record(z.string(), z.string().trim().max(100)).optional().default({}),
});

const koliInclude = {
    items: {
        include: {
            returnOrder: { select: { rmaNumber: true } },
            instructions: { where: { status: { in: ACTIVE_INSTRUCTION_STATUSES } } },
        },
    },
} satisfies Prisma.KoliInclude;
type Koli = Prisma.KoliGetPayload<{ include: typeof koliInclude }>;

const toKoliItem = (item: Koli['items'][number]): KoliItem => ({
    rmaNumber: item.returnOrder.rmaNumber,
    instruction: item.instructions[0] ?? null,
});

/** Alasan koli belum boleh diserahkan ke kurir, atau null bila siap. */
export function koliBlockReason(koli: Koli): string | null {
    if (koli.courierManifestId) return 'Sudah diserahkan ke kurir.';
    if (koli.weightKg === null) return 'Belum ditimbang.';
    if (koli.items.some((i) => i.outboundReconciliationStatus.startsWith('HOLD'))) return 'Ada barang yang HOLD.';
    const notReceived = koli.items.some(
        (i) =>
            i.packingStatus !== 'HANDED_TO_OUTBOUND' ||
            !['MATCHED', 'RELEASED'].includes(i.outboundReconciliationStatus) ||
            i.outboundReleasedAt
    );
    if (notReceived) return 'Belum dikonfirmasi diterima Outbound.';
    if (koli.items.some((i) => !i.instructions[0] || !isShippingType(i.instructions[0].type))) {
        return 'Ada barang tanpa instruksi pengiriman aktif dari RL.';
    }
    return koliMixReason(koli.items.map(toKoliItem));
}

/**
 * Order ship-out baru SETTLED setelah SEMUA barangnya benar-benar keluar. Order campuran yang masih
 * punya barang jalur Stock Control (packingStatus NOT_APPLICABLE) diselesaikan oleh jalur SC.
 */
async function settleOrderIfAllOut(tx: Tx, orderId: string, userId: string) {
    const order = await tx.returnOrder.findUnique({
        where: { id: orderId },
        select: { status: true, returnItems: { select: { outboundReleasedAt: true } } },
    });
    if (!order || (order.status !== 'GRADED' && order.status !== 'DISPOSITION_PENDING')) return;
    if (!order.returnItems.every((i) => i.outboundReleasedAt)) return;

    await tx.returnOrder.update({ where: { id: orderId }, data: { status: 'SETTLED' } });
    await tx.auditLog.create({
        data: {
            entityType: 'ReturnOrder',
            entityId: orderId,
            action: 'STATUS_CHANGE',
            previousState: { rmaStatus: order.status },
            newState: { rmaStatus: 'SETTLED', reason: 'Semua barang ship-out diserahkan ke kurir' },
            performedById: userId,
        },
    });
}

export class CourierHandoverService {
    /** Koli yang sudah di tangan Outbound dan belum diserahkan ke kurir (termasuk yang tertahan). */
    static async getOutboundKolis() {
        const kolis = await prisma.koli.findMany({
            where: {
                courierManifestId: null,
                items: {
                    some: {
                        packingStatus: 'HANDED_TO_OUTBOUND',
                        outboundReleasedAt: null,
                        outboundReconciliationStatus: { in: ['MATCHED', 'RELEASED', 'HOLD_UNSCHEDULED', 'HOLD_MISMATCH'] },
                    },
                },
            },
            orderBy: { createdAt: 'asc' },
            include: koliInclude,
        });
        return kolis.map((koli) => ({
            code: koli.code,
            weightKg: koli.weightKg,
            blockReason: koliBlockReason(koli),
            items: koli.items.map((i) => ({
                id: i.id,
                rmaNumber: i.returnOrder.rmaNumber,
                productName: i.productName,
                quantity: i.quantity,
                type: i.instructions[0]?.type ?? null,
                destinationName: i.instructions[0]?.destinationName ?? null,
                logisticsPartner: i.instructions[0]?.logisticsPartner ?? null,
                outboundAwb: i.instructions[0]?.outboundAwb ?? null,
            })),
        }));
    }

    static async createHandover(input: unknown, userId: string) {
        const data = courierHandoverSchema.parse(input);
        const codes = [...new Set(data.packageCodes)];
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const kolis = await tx.koli.findMany({ where: { code: { in: codes } }, include: koliInclude });
            if (kolis.length !== codes.length) throw new Error('Beberapa koli tidak ditemukan.');

            for (const koli of kolis) {
                const reason = koliBlockReason(koli);
                if (reason) throw new Error(`Koli ${koli.code}: ${reason}`);
            }

            const items = kolis.flatMap((k) => k.items);
            const otherLogistics = items.find((i) => {
                const planned = i.instructions[0].logisticsPartner;
                return planned && !sameText(planned, data.logisticsPartner);
            });
            if (otherLogistics) {
                throw new Error(
                    `${otherLogistics.returnOrder.rmaNumber}: instruksi RL memakai logistik "${otherLogistics.instructions[0].logisticsPartner}", bukan "${data.logisticsPartner}".`
                );
            }

            const awbs = resolveAwbs(items.map(toKoliItem), data.awbs);
            for (const [rmaNumber, awb] of awbs) {
                if (!awb) continue;
                const clash = await tx.returnItem.findFirst({
                    where: {
                        outboundAwb: { equals: awb, mode: 'insensitive' },
                        returnOrder: { rmaNumber: { not: rmaNumber } },
                    },
                    select: { returnOrder: { select: { rmaNumber: true } } },
                });
                if (clash) throw new Error(`AWB ${awb} sudah dipakai ${clash.returnOrder.rmaNumber}.`);
            }

            const countToday = await tx.courierHandoverManifest.count({
                where: { createdAt: { gte: startOfWibDay(now) } },
            });
            const manifest = await tx.courierHandoverManifest.create({
                data: {
                    manifestNumber: generateHandoverManifestNumber('KRR', countToday),
                    logisticsPartner: data.logisticsPartner,
                    courierName: data.courierName,
                    handedOverById: userId,
                },
            });

            // Syarat di klausa update supaya satu koli tidak diserahkan dua kali.
            const claimed = await tx.koli.updateMany({
                where: { code: { in: codes }, courierManifestId: null },
                data: { courierManifestId: manifest.id },
            });
            if (claimed.count !== codes.length) throw new Error('Koli sudah diserahkan user lain. Muat ulang halaman.');

            for (const item of items) {
                const ticket = item.instructions[0];
                const awb = awbs.get(item.returnOrder.rmaNumber) ?? null;
                const closed = await tx.rlInstruction.updateMany({
                    where: { id: ticket.id, status: { in: ACTIVE_INSTRUCTION_STATUSES } },
                    data: {
                        status: 'DONE',
                        activeKey: null,
                        closedById: userId,
                        closedAt: now,
                        logisticsPartner: data.logisticsPartner,
                        outboundAwb: awb,
                    },
                });
                if (closed.count === 0) throw new Error(`${ticket.ticketNumber} sudah berubah. Muat ulang halaman.`);

                await tx.returnItem.update({
                    where: { id: item.id },
                    data: { outboundReleasedAt: now, outboundReleasedById: userId, outboundAwb: awb, currentBinId: null },
                });
                if (item.currentBinId) await releaseBinCapacityWithinTx(tx, item.currentBinId, item.quantity);

                await tx.auditLog.createMany({
                    data: [
                        {
                            entityType: 'ReturnItem',
                            entityId: item.id,
                            action: 'RL_INSTRUCTION_DONE',
                            newState: { ticketNumber: ticket.ticketNumber },
                            performedById: userId,
                        },
                        {
                            entityType: 'ReturnItem',
                            entityId: item.id,
                            action: 'HANDOVER_TO_COURIER',
                            newState: {
                                manifestNumber: manifest.manifestNumber,
                                courierName: data.courierName,
                                logisticsPartner: data.logisticsPartner,
                                awb,
                            },
                            performedById: userId,
                        },
                    ],
                });
            }

            for (const orderId of new Set(items.map((i) => i.returnOrderId))) {
                await settleOrderIfAllOut(tx, orderId, userId);
            }

            return { id: manifest.id, manifestNumber: manifest.manifestNumber, koliCount: codes.length, itemCount: items.length };
        }, { timeout: 30_000 });
    }
}
