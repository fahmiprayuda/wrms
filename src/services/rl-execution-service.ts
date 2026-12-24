/** Eksekusi fisik tiket instruksi RL oleh Stock Control (Issue #45). */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
    canHandleInstruction,
    executeInstructionSchema,
    handToPackerSchema,
    reQcHandoverSchema,
    canReturnFromQc,
    nextExecutionStep,
    type NextStep,
} from '@/lib/rl-instruction';
import { generateHandoverManifestNumber } from '@/constants/rma';
import { startOfWibDay } from '@/lib/wib';
import { releaseBinCapacityWithinTx } from '@/services/disposition-execution-service';
import { createPackerHandoverWithinTx } from '@/services/packer-service';
import { SC_PACKER_NOTE } from '@/lib/surat-jalan';

type Tx = Prisma.TransactionClient;

const FORBIDDEN = 'Hanya tim Stock Control yang dapat mengeksekusi tiket.';
const STALE = 'Status tiket atau barang sudah berubah. Muat ulang halaman.';

async function loadTicket(tx: Tx, ticketId: string) {
    const ticket = await tx.rlInstruction.findUnique({
        where: { id: ticketId },
        include: { returnItem: true, destinationBin: true },
    });
    if (!ticket) throw new Error('Tiket tidak ditemukan.');
    return ticket;
}
type Ticket = Awaited<ReturnType<typeof loadTicket>>;

function assertStep(ticket: Ticket, expected: NextStep) {
    const step = nextExecutionStep({
        type: ticket.type,
        status: ticket.status,
        sentToQcAt: ticket.sentToQcAt,
        qcDoneAt: ticket.qcDoneAt,
        returnedByQc: Boolean(ticket.reQcReturnManifestId),
        inStorage: Boolean(ticket.returnItem.currentBinId) && ticket.returnItem.packingStatus === 'NOT_APPLICABLE',
    });
    if (step !== expected) throw new Error(`${ticket.ticketNumber}: aksi ini tidak berlaku untuk tiket saat ini. ${STALE}`);
}

/** Pindahkan barang ke bin, dengan cek kapasitas di klausa WHERE supaya aman dari konkurensi. */
async function moveToBin(tx: Tx, ticket: Ticket, binCode: string, userId: string) {
    const item = ticket.returnItem;
    const bin = await tx.inventoryBin.findFirst({ where: { code: { equals: binCode, mode: 'insensitive' } } });
    if (!bin) throw new Error(`Bin "${binCode}" tidak ditemukan.`);
    if (bin.id === item.currentBinId) return bin;

    const reserved = await tx.inventoryBin.updateMany({
        where: { id: bin.id, currentOccupancy: { lte: bin.capacity - item.quantity } },
        data: { currentOccupancy: { increment: item.quantity } },
    });
    if (reserved.count === 0) throw new Error(`Kapasitas bin "${bin.code}" tidak cukup untuk ${item.quantity} unit.`);
    if (item.currentBinId) await releaseBinCapacityWithinTx(tx, item.currentBinId, item.quantity);

    await tx.returnItem.update({ where: { id: item.id }, data: { currentBinId: bin.id } });
    await audit(tx, item.id, 'BIN_MOVED', { ticketNumber: ticket.ticketNumber, binCode: bin.code }, userId);
    return bin;
}

async function audit(tx: Tx, itemId: string, action: string, newState: Prisma.InputJsonValue, userId: string) {
    await tx.auditLog.create({
        data: { entityType: 'ReturnItem', entityId: itemId, action, newState, performedById: userId },
    });
}

async function closeTicket(tx: Tx, ticket: Ticket, userId: string) {
    const { count } = await tx.rlInstruction.updateMany({
        where: { id: ticket.id, status: 'IN_PROGRESS' },
        data: { status: 'DONE', activeKey: null, closedById: userId, closedAt: new Date() },
    });
    if (count === 0) throw new Error(STALE);
    await audit(tx, ticket.returnItemId, 'RL_INSTRUCTION_DONE', { ticketNumber: ticket.ticketNumber }, userId);
}

/** Setelah QC ulang dan barang tersimpan, order kembali SETTLED bila tidak ada yang masih berjalan. */
async function restoreOrderStatus(tx: Tx, orderId: string) {
    const openReQc = await tx.rlInstruction.count({
        where: { type: 'RE_QC', activeKey: { not: null }, returnItem: { returnOrderId: orderId } },
    });
    const unstored = await tx.returnItem.count({
        where: { returnOrderId: orderId, packingStatus: 'NOT_APPLICABLE', currentBinId: null, outboundReleasedAt: null },
    });
    if (openReQc > 0 || unstored > 0) return;
    await tx.returnOrder.updateMany({
        where: { id: orderId, status: 'GRADED', needsReQc: false },
        data: { status: 'SETTLED' },
    });
}

export class RlExecutionService {
    static async execute(ticketId: string, input: unknown, userId: string, role?: string | null) {
        if (!canHandleInstruction(role)) throw new Error(FORBIDDEN);
        const command = executeInstructionSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            const ticket = await loadTicket(tx, ticketId);
            const item = ticket.returnItem;

            if (command.action === 'RELOCATE') {
                assertStep(ticket, 'RELOCATE');
                if (command.binCode.toLowerCase() !== ticket.destinationBin?.code.toLowerCase()) {
                    throw new Error(`Bin tidak sesuai. Tiket ini meminta bin ${ticket.destinationBin?.code ?? '-'}.`);
                }
                await moveToBin(tx, ticket, command.binCode, userId);
                await closeTicket(tx, ticket, userId);
            } else {
                assertStep(ticket, 'RECEIVE_FROM_QC');
                await moveToBin(tx, ticket, command.binCode, userId);
                await closeTicket(tx, ticket, userId);
                await restoreOrderStatus(tx, item.returnOrderId);
            }
            return ticket.ticketNumber;
        });
    }

    /** Serahkan barang dari storage ke Packer dalam satu manifest. Tiket selesai saat Outbound melepas. */
    static async handToPacker(input: unknown, userId: string, role?: string | null) {
        if (!canHandleInstruction(role)) throw new Error(FORBIDDEN);
        const { ticketIds, packerId } = handToPackerSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            const tickets = [];
            for (const id of new Set(ticketIds)) {
                const ticket = await loadTicket(tx, id);
                assertStep(ticket, 'HAND_TO_PACKER');
                tickets.push(ticket);
            }
            const itemIds = tickets.map((t) => t.returnItemId);
            const { count } = await tx.returnItem.updateMany({
                where: { id: { in: itemIds }, packingStatus: 'NOT_APPLICABLE', outboundReleasedAt: null },
                data: { packingStatus: 'PENDING_PACKING' },
            });
            if (count !== itemIds.length) throw new Error(STALE);

            const manifest = await createPackerHandoverWithinTx(
                tx,
                { receivedByPackerId: packerId, returnItemIds: itemIds, notes: SC_PACKER_NOTE },
                userId,
                itemIds,
                new Date()
            );
            return { id: manifest!.id, manifestNumber: manifest!.manifestNumber };
        }, { timeout: 30_000 });
    }

    /** QC ulang dua arah: SC menyerahkan ke QC, atau QC mengembalikan ke SC. */
    static async handoverReQc(input: unknown, userId: string, role?: string | null) {
        const data = reQcHandoverSchema.parse(input);
        const toQc = data.direction === 'SC_TO_QC';
        if (toQc ? !canHandleInstruction(role) : !canReturnFromQc(role)) {
            throw new Error(toQc ? FORBIDDEN : 'Hanya tim QC yang dapat menyerahkan hasil QC ulang.');
        }
        const now = new Date();

        return await prisma.$transaction(async (tx) => {
            const receiver = await tx.user.findUnique({ where: { id: data.receiverId }, select: { isActive: true } });
            if (!receiver?.isActive) throw new Error('Petugas penerima tidak ditemukan atau tidak aktif.');

            const tickets: Ticket[] = [];
            for (const id of new Set(data.ticketIds)) {
                const ticket = await loadTicket(tx, id);
                assertStep(ticket, toQc ? 'SEND_TO_QC' : 'WAITING_RETURN');
                tickets.push(ticket);
            }

            const countToday = await tx.reQcManifest.count({ where: { createdAt: { gte: startOfWibDay(now) } } });
            const manifest = await tx.reQcManifest.create({
                data: {
                    manifestNumber: generateHandoverManifestNumber('RQC', countToday),
                    direction: data.direction,
                    handedOverById: userId,
                    receivedById: data.receiverId,
                    notes: data.notes || null,
                },
            });

            for (const ticket of tickets) {
                const item = ticket.returnItem;
                if (toQc) {
                    if (!item.currentGrade) {
                        throw new Error(`${ticket.ticketNumber}: barang belum pernah di-QC, jadi belum bisa QC ulang.`);
                    }
                    if (item.packerHandoverManifestId) {
                        throw new Error(`${ticket.ticketNumber}: barang sudah diserahkan ke Packer.`);
                    }
                }
                // Syarat di klausa update supaya satu tiket tidak diserahkan dua kali.
                const { count } = await tx.rlInstruction.updateMany({
                    where: {
                        id: ticket.id,
                        status: 'IN_PROGRESS',
                        ...(toQc ? { sentToQcAt: null } : { reQcReturnManifestId: null }),
                    },
                    data: toQc
                        ? { sentToQcAt: now, reQcSentManifestId: manifest.id }
                        : { reQcReturnManifestId: manifest.id },
                });
                if (count === 0) throw new Error(STALE);

                if (toQc) {
                    if (item.currentBinId) {
                        await releaseBinCapacityWithinTx(tx, item.currentBinId, item.quantity);
                        await tx.returnItem.update({ where: { id: item.id }, data: { currentBinId: null } });
                    }
                    await tx.returnOrder.update({
                        where: { id: item.returnOrderId },
                        data: { needsReQc: true, reQcReason: `${ticket.ticketNumber}: ${ticket.reason ?? 'QC ulang dari RL'}` },
                    });
                }
                await audit(
                    tx,
                    item.id,
                    toQc ? 'RE_QC_SENT_TO_QC' : 'RE_QC_RETURNED_TO_SC',
                    { ticketNumber: ticket.ticketNumber, manifestNumber: manifest.manifestNumber },
                    userId
                );
            }
            return { id: manifest.id, manifestNumber: manifest.manifestNumber };
        }, { timeout: 30_000 });
    }

    /** Barang yang selesai QC ulang dan menunggu diserahkan QC ke Stock Control. */
    static async getReQcAwaitingReturn() {
        return await prisma.rlInstruction.findMany({
            where: { type: 'RE_QC', status: 'IN_PROGRESS', qcDoneAt: { not: null }, reQcReturnManifestId: null },
            orderBy: { qcDoneAt: 'asc' },
            include: {
                returnItem: {
                    select: {
                        sku: true,
                        productName: true,
                        quantity: true,
                        returnOrder: { select: { rmaNumber: true } },
                    },
                },
            },
        });
    }
}
