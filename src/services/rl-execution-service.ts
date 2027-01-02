/** Eksekusi fisik tiket instruksi RL oleh Stock Control (Issue #45, #113). */
import { lockSequence } from '@/lib/sequence-lock';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
    canHandleInstruction,
    executeInstructionSchema,
    handToPackerSchema,
    pickingMissingSchema,
    reQcHandoverSchema,
    nextExecutionStep,
    type NextStep,
} from '@/lib/rl-instruction';
import { generateHandoverManifestNumber } from '@/constants/rma';
import { arrivalsOnly } from '@/lib/qc-form-name';
import { pickProblem } from '@/lib/re-qc-picking';
import { lockOrdersOfItems } from '@/lib/row-lock';
import { awbsOfItem, isSameCode } from '@/lib/shared-awb';
import { binProblem } from '@/lib/storage';
import { startOfWibDay } from '@/lib/wib';
import { releaseBinWithinTx } from '@/services/disposition-execution-service';
import { openInvestigationWithinTx } from '@/services/investigation-service';
import { positionInclude, positionOf } from '@/services/inventory-service';
import { boxWorkProblem } from '@/lib/sc-box';
import { assertBoxTickets, assertWholeBoxes, boxMembersWithinTx, leaveBoxWithinTx, loadBoxes } from '@/services/sc-box-service';
import { assertStorageFree } from '@/services/same-storage-service';
import { createPackerHandoverWithinTx } from '@/services/packer-service';
import { ensureFirstArrival } from '@/services/qc-rejection-service';
import { leaveStockControlWithinTx, relocateStayWithinTx, resolvePicWithinTx } from '@/services/stock-control-service';
import { assertNotSharedAwb } from '@/services/shared-awb-guard';
import { SC_PACKER_NOTE } from '@/lib/surat-jalan';

type Tx = Prisma.TransactionClient;

const FORBIDDEN = 'Hanya tim Stock Control yang dapat mengeksekusi tiket.';
const STALE = 'Status tiket atau barang sudah berubah. Muat ulang halaman.';

async function loadTicket(tx: Tx, ticketId: string) {
    const ticket = await tx.rlInstruction.findUnique({
        where: { id: ticketId },
        include: { returnItem: { include: positionInclude }, destinationBin: true },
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
        inStorage: positionOf(ticket.returnItem).stage === 'STORED',
    });
    if (step !== expected) throw new Error(`${ticket.ticketNumber}: aksi ini tidak berlaku untuk tiket saat ini. ${STALE}`);
}

/** Pindahkan barang ke bin. */
async function moveToBin(tx: Tx, ticket: Ticket, binCode: string, userId: string, picId: string) {
    const item = ticket.returnItem;
    const bin = await tx.inventoryBin.findFirst({ where: { code: { equals: binCode, mode: 'insensitive' } } });
    if (!bin) throw new Error(`Bin "${binCode}" tidak ditemukan.`);
    const problem = binProblem(bin);
    if (problem) throw new Error(`${problem} Minta RL membatalkan tiket ini dan membuat yang baru.`);
    if (bin.id === item.currentBinId) return bin;
    await assertStorageFree(tx, { ...item, rmaNumber: item.returnOrder.rmaNumber }, bin.binType);

    await tx.inventoryBin.update({
        where: { id: bin.id },
        data: { currentOccupancy: { increment: item.quantity } },
    });
    if (item.currentBinId) await releaseBinWithinTx(tx, item.currentBinId, item.quantity);

    await tx.returnItem.update({ where: { id: item.id }, data: { currentBinId: bin.id } });
    await relocateStayWithinTx(tx, item, bin, { picId, at: new Date() });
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

/** Tiket beserta posisi barangnya, dibaca ulang setelah RMA terkunci. */
async function loadPick(tx: Tx, ticketId: string) {
    const ticket = await tx.rlInstruction.findUnique({ where: { id: ticketId }, include: { returnItem: { include: positionInclude } } });
    if (!ticket) throw new Error('Tiket tidak ditemukan.');
    const { returnItem: item } = ticket;
    const problem = pickProblem({ ...ticket, position: positionOf(item) });
    if (problem) throw new Error(`${item.returnOrder.rmaNumber}: ${problem}`);
    return { ticket, item, rmaNumber: item.returnOrder.rmaNumber };
}

/** Kunci RMA dari tiket-tiket ini. Urutannya tetap, jadi dua petugas yang menyerahkan bersamaan berjalan bergantian. */
async function lockTicketOrders(tx: Tx, ticketIds: string[]) {
    const tickets = await tx.rlInstruction.findMany({ where: { id: { in: ticketIds } }, select: { returnItemId: true } });
    await lockOrdersOfItems(tx, tickets.map((t) => t.returnItemId));
}

export class RlExecutionService {
    static async execute(ticketId: string, input: unknown, userId: string, role?: string | null) {
        if (!canHandleInstruction(role)) throw new Error(FORBIDDEN);
        const command = executeInstructionSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            const ticket = await loadTicket(tx, ticketId);
            assertStep(ticket, 'RELOCATE');
            const contents = (await loadBoxes([ticket.returnItem], tx)).get(ticket.returnItem.scBoxId ?? '');
            const problem = contents && boxWorkProblem(contents.members);
            if (problem) throw new Error(problem);
            if (command.binCode.toLowerCase() !== ticket.destinationBin?.code.toLowerCase()) {
                throw new Error(`Bin tidak sesuai. Tiket ini meminta bin ${ticket.destinationBin?.code ?? '-'}.`);
            }
            const picId = await resolvePicWithinTx(tx, command.picId, userId);
            // Barang satu box pindah bersama, jadi tiket isi box yang lain ikut selesai.
            const boxTicketIds = contents ? (await boxMembersWithinTx(tx, [ticket.returnItemId])).map((m) => m.instructions[0].id) : [ticket.id];
            const done: string[] = [];
            for (const id of boxTicketIds) {
                const member = await loadTicket(tx, id);
                assertStep(member, 'RELOCATE');
                await moveToBin(tx, member, command.binCode, userId, picId);
                await closeTicket(tx, member, userId);
                done.push(member.ticketNumber);
            }
            return done.join(', ');
        });
    }

    /** Serahkan barang dari storage ke Packer dalam satu manifest. Tiket selesai saat Outbound melepas. */
    static async handToPacker(input: unknown, userId: string, role?: string | null) {
        if (!canHandleInstruction(role)) throw new Error(FORBIDDEN);
        const { ticketIds, packerId, picId } = handToPackerSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            const tickets = [];
            for (const id of new Set(ticketIds)) {
                const ticket = await loadTicket(tx, id);
                assertStep(ticket, 'HAND_TO_PACKER');
                tickets.push(ticket);
            }
            const itemIds = tickets.map((t) => t.returnItemId);
            await assertWholeBoxes(tx, itemIds, 'Serahkan ke Packer');
            await assertBoxTickets(tx, itemIds);
            const { count } = await tx.returnItem.updateMany({
                where: { id: { in: itemIds }, packingStatus: 'NOT_APPLICABLE', outboundReleasedAt: null },
                data: { packingStatus: 'PENDING_PACKING' },
            });
            if (count !== itemIds.length) throw new Error(STALE);

            const picOut = await resolvePicWithinTx(tx, picId, userId);
            const manifest = await createPackerHandoverWithinTx(
                tx,
                { receivedByPackerId: packerId, returnItemIds: itemIds, notes: SC_PACKER_NOTE },
                userId,
                itemIds,
                new Date(),
                picOut
            );
            return { id: manifest!.id, manifestNumber: manifest!.manifestNumber };
        }, { timeout: 30_000 });
    }

    /**
     * SC menyerahkan barang QC ulang yang sudah diambil dari rak ke QC (Issue #113). Setiap barang membuka satu
     * putaran QC ulang; sejak itu alurnya sama dengan paket yang baru datang.
     */
    static async handoverReQc(input: unknown, userId: string, role?: string | null) {
        if (!canHandleInstruction(role)) throw new Error(FORBIDDEN);
        const { items: picks, receiverId, notes, picId } = reQcHandoverSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            const receiver = await tx.user.findUnique({ where: { id: receiverId }, select: { isActive: true, role: true } });
            if (!receiver?.isActive || receiver.role !== 'QC_INSPECTOR') throw new Error('Penerima harus petugas QC yang aktif.');
            const picOut = await resolvePicWithinTx(tx, picId, userId);

            await lockTicketOrders(tx, picks.map((p) => p.ticketId));
            const now = new Date();
            await lockSequence(tx, 'RQC');
            const countToday = await tx.reQcManifest.count({ where: { createdAt: { gte: startOfWibDay(now) } } });
            const manifest = await tx.reQcManifest.create({
                data: {
                    manifestNumber: generateHandoverManifestNumber('RQC', countToday),
                    direction: 'SC_TO_QC',
                    handedOverById: userId,
                    receivedById: receiverId,
                    notes: notes || null,
                },
            });

            const loaded = [];
            for (const pick of picks) loaded.push({ pick, ...(await loadPick(tx, pick.ticketId)) });
            const itemIds = loaded.map((l) => l.item.id);
            await assertWholeBoxes(tx, itemIds, 'Ambil dan serahkan');

            for (const { pick, ticket, item, rmaNumber } of loaded) {
                const { returnOrderId } = item;
                await ensureFirstArrival(tx, returnOrderId);
                const shipments = await tx.returnShipment.findMany({ where: { returnOrderId }, orderBy: { shipmentSeq: 'asc' } });

                if (pick.method === 'SCAN') {
                    // Satu scan berlaku untuk seluruh isi box (Issue #123).
                    const owner = [{ item, rmaNumber }, ...loaded.filter((l) => l.item.scBoxId !== null && l.item.scBoxId === item.scBoxId)].find(
                        (l) => [l.rmaNumber, ...awbsOfItem(l.item)].some((code) => isSameCode(code, pick.scannedCode!))
                    );
                    if (!owner) throw new Error(`Kode scan "${pick.scannedCode}" tidak cocok dengan ${rmaNumber}.`);
                    await assertNotSharedAwb(tx, pick.scannedCode!, owner.rmaNumber);
                }

                // Syarat di klausa update supaya tiket yang baru dibatalkan RL tidak ikut terserahkan.
                const { count } = await tx.rlInstruction.updateMany({
                    where: { id: ticket.id, status: 'IN_PROGRESS', sentToQcAt: null },
                    data: { sentToQcAt: now, reQcSentManifestId: manifest.id },
                });
                if (count === 0) throw new Error(`${rmaNumber}: ${STALE}`);

                if (item.currentBinId) {
                    await releaseBinWithinTx(tx, item.currentBinId, item.quantity);
                    await tx.returnItem.update({ where: { id: item.id }, data: { currentBinId: null } });
                }

                await leaveStockControlWithinTx(tx, item.id, { reason: 'RE_QC', picId: picOut, at: now });

                const arrivals = arrivalsOnly(shipments);
                const lastArrival = arrivals.at(-1)!;
                // Resinya milik kedatangan yang membawa barang ini, bukan paket lain dari RMA yang sama (Issue #139).
                const carrier =
                    arrivals.find((s) => s.id === item.arrivalId) ?? arrivals.findLast((s) => s.shipmentType === 'MAIN') ?? lastArrival;
                const reQcSeq = Math.max(...shipments.map((s) => s.reQcSeq)) + 1;
                await tx.returnShipment.create({
                    data: {
                        returnOrderId,
                        shipmentType: 'RE_QC',
                        shipmentSeq: lastArrival.shipmentSeq,
                        reQcSeq,
                        rlInstructionId: ticket.id,
                        trackingNumber: carrier.trackingNumber,
                        courierName: carrier.courierName,
                        boxId: item.scBoxId,
                        handoverAt: now,
                        qcHandoverAt: now,
                        receivedById: userId,
                    },
                });
                await audit(
                    tx,
                    item.id,
                    'RE_QC_SENT_TO_QC',
                    {
                        ticketNumber: ticket.ticketNumber,
                        manifestNumber: manifest.manifestNumber,
                        reQcSeq,
                        binCode: item.currentBin?.code ?? null,
                        receiveMethod: pick.method,
                        scannedCode: pick.method === 'SCAN' ? pick.scannedCode! : null,
                        manualReason: pick.method === 'MANUAL' ? pick.manualReason! : null,
                    },
                    userId
                );
            }
            await leaveBoxWithinTx(tx, itemIds);
            return { id: manifest.id, manifestNumber: manifest.manifestNumber, count: picks.length };
        }, { timeout: 60_000 });
    }

    /** Barang tidak ada di rak saat mau diambil. Tiketnya menunggu hasil pencarian, barang lain tetap jalan. */
    static async reportMissingAtPicking(ticketId: string, input: unknown, userId: string, role?: string | null) {
        if (!canHandleInstruction(role)) throw new Error(FORBIDDEN);
        const { notes } = pickingMissingSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            await lockTicketOrders(tx, [ticketId]);
            const { item, rmaNumber } = await loadPick(tx, ticketId);
            await openInvestigationWithinTx(tx, { returnItemId: item.id, source: 'PICKING', notes, openedById: userId });
            // Isi box yang lain tetap bisa diambil.
            await leaveBoxWithinTx(tx, [item.id]);
            return { rmaNumber };
        });
    }
}
