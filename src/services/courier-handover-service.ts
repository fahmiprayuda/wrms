/** Serah terima Outbound -> Kurir: titik barang benar-benar keluar dari gudang return (Issue #47). */
import { settleOrderIfComplete } from '@/lib/order-settlement';
import { lockSequence } from '@/lib/sequence-lock';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { latestOf } from '@/lib/age';
import { prisma } from '@/lib/prisma';
import { generateHandoverManifestNumber } from '@/constants/rma';
import { startOfWibDay } from '@/lib/wib';
import { awbKey, boxName, koliMixReason, orderBox, resolveAwbs, rmasOf, sameText } from '@/lib/koli';
import { ACTIVE_INSTRUCTION_STATUSES, isShippingType } from '@/lib/rl-instruction';
import { originLabel, originSelect } from '@/lib/package-content';
import { shipOutInclude, toKoliItem } from '@/lib/ship-out';
import { releaseBinWithinTx } from '@/services/disposition-execution-service';


export const courierHandoverSchema = z.object({
    logisticsPartner: z.string().trim().min(1, 'Logistik wajib diisi.').max(100),
    courierName: z.string().trim().min(1, 'Nama kurir / penerima wajib diisi.').max(100),
    packageCodes: z.array(z.string().min(1)).min(1, 'Pilih minimal 1 koli.').max(200),
    /** AWB per RMA di tiap box (`awbKey`), hanya dipakai bila instruksi RL belum mengisinya. */
    awbs: z.record(z.string(), z.string().trim().max(100)).optional().default({}),
});

const koliInclude = {
    items: {
        include: {
            returnOrder: { select: { rmaNumber: true, senderName: true } },
            arrival: originSelect.arrival,
            ...shipOutInclude,
            outboundHandoverManifest: { select: { outboundConfirmedAt: true } },
        },
    },
} satisfies Prisma.KoliInclude;
type Koli = Prisma.KoliGetPayload<{ include: typeof koliInclude }>;

/** RMA dalam koli yang masih HOLD. Satu saja sudah menahan seluruh box. */
export const heldRmas = (koli: Koli) => rmasOf(koli.items.filter((i) => i.outboundReconciliationStatus.startsWith('HOLD')));

/** Alasan koli belum boleh diserahkan ke kurir, atau null bila siap. */
export function koliBlockReason(koli: Koli): string | null {
    if (koli.courierManifestId) return 'Sudah diserahkan ke kurir.';
    if (koli.weightKg === null) return 'Belum ditimbang.';
    const held = heldRmas(koli);
    if (held.length > 0) return `Masih HOLD: ${held.join(', ')}.`;
    const notReceived = koli.items.some(
        (i) =>
            i.packingStatus !== 'HANDED_TO_OUTBOUND' ||
            !['MATCHED', 'RELEASED'].includes(i.outboundReconciliationStatus) ||
            i.outboundReleasedAt
    );
    if (notReceived) return 'Belum dikonfirmasi diterima Outbound.';
    const uninstructed = rmasOf(koli.items.filter((i) => !i.instructions[0] || !isShippingType(i.instructions[0].type)));
    if (uninstructed.length > 0) return `Belum ada instruksi pengiriman aktif dari RL: ${uninstructed.join(', ')}.`;
    return koliMixReason(koli.items.map(toKoliItem));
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
            held: heldRmas(koli).length > 0,
            /** Kapan Outbound menerima koli ini dari Packer. */
            receivedAt: latestOf(...koli.items.map((i) => i.outboundHandoverManifest?.outboundConfirmedAt)),
            items: orderBox(koli.items).map((i) => ({
                id: i.id,
                rmaNumber: i.returnOrder.rmaNumber,
                /** Keterangan untuk barang dari paket susulan (Issue #139). */
                origin: originLabel(i),
                boxOrder: i.boxOrder,
                productName: i.productName,
                quantity: i.quantity,
                pcsPerQty: i.pcsPerQty,
                physicalPcs: i.physicalPcs,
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
                if (reason) throw new Error(`${boxName(rmasOf(koli.items))}: ${reason}`);
            }

            const items = kolis.flatMap((k) => k.items.map((i) => ({ ...i, koliCode: k.code })));
            const otherLogistics = items.find((i) => {
                const planned = i.instructions[0].logisticsPartner;
                return planned && !sameText(planned, data.logisticsPartner);
            });
            if (otherLogistics) {
                throw new Error(
                    `${otherLogistics.returnOrder.rmaNumber}: instruksi RL memakai logistik "${otherLogistics.instructions[0].logisticsPartner}", bukan "${data.logisticsPartner}".`
                );
            }

            const awbs = resolveAwbs(items.map((i) => ({ ...toKoliItem(i), koliCode: i.koliCode })), data.awbs);
            const awbOf = (i: (typeof items)[number]) => awbs.get(awbKey({ koliCode: i.koliCode, rmaNumber: i.returnOrder.rmaNumber })) ?? null;
            for (const item of items) {
                const awb = awbOf(item);
                const { rmaNumber } = item.returnOrder;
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

            await lockSequence(tx, 'KRR');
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
                const awb = awbOf(item);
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
                if (item.currentBinId) await releaseBinWithinTx(tx, item.currentBinId, item.quantity);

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
                await settleOrderIfComplete(tx, orderId, userId, 'Semua barang selesai diproses');
            }

            return { id: manifest.id, manifestNumber: manifest.manifestNumber, koliCount: codes.length, itemCount: items.length };
        }, { timeout: 30_000 });
    }
}
