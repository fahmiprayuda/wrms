import { latestOf } from '@/lib/age';
import { positionInclude, positionOf, type PositionedItem } from '@/services/inventory-service';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { qtySelect } from '@/lib/units';
import { wibDateStamp } from '@/lib/wib';
import {
    ACTIVE_INSTRUCTION_STATUSES,
    SHIPPING_TYPES,
    canHandleInstruction,
    canManageInstruction,
    createInstructionsSchema,
    ineligibleReason,
    instructionActionSchema,
    isShippingType,
    pickupDateProblem,
    reQcIneligibleReason,
    type InstructionAction,
    type ParsedInstruction,
    instructionInputSchema,
} from '@/lib/rl-instruction';
import { canInspect } from '@/lib/qc-form';
import { currentItemsFirst } from '@/lib/qc-result';
import type { ReQcTicket } from '@/lib/re-qc-picking';
import {
    REQUEST_RE_QC_ROLE_MESSAGE,
    reQcRequestSchema,
    requestArrivalProblem,
    requestItemProblem,
    type ReQcRequestOption,
} from '@/lib/re-qc-request';
import { awbsOf } from '@/lib/shared-awb';
import { matchImportRow, type ImportRow } from '@/lib/rl-instruction-xlsx';
import { packageCaseStatus } from '@/lib/investigation';
import { BLOCKING_INVESTIGATION_STATUSES, packageMissingWhere } from '@/services/investigation-service';
import { releaseHoldWithinTx } from '@/services/outbound-handover-service';
import { qcLockOrderSelect } from '@/services/qc-result-service';
import { lockOrdersOfItems } from '@/lib/row-lock';
import { boxTicketProblem, boxWorkProblem, type BoxMember } from '@/lib/sc-box';
import { assertBoxTickets, loadBoxes, type BoxContents } from '@/services/sc-box-service';

const itemInclude = positionInclude;
const CLOSED_TICKET_DAYS = 7;

type ItemWithContext = PositionedItem;

function reasonFor(item: ItemWithContext) {
    return ineligibleReason({
        handoverComplete: item.returnOrder.isHandoverComplete,
        orderCancelled: item.returnOrder.status === 'CANCELLED',
        released: Boolean(item.outboundReleasedAt),
        underInvestigation: item.investigations.length > 0 || packageCaseStatus(item, item.returnOrder.shipments) !== null,
        hasActiveTicket: item.instructions.length > 0,
    });
}

const reQcReasonFor = (item: ItemWithContext) =>
    reQcIneligibleReason({ graded: item.currentGrade !== null, bin: item.currentBin, position: positionOf(item) });

function toItemRow(item: ItemWithContext, boxes: Map<string, BoxContents>) {
    const contents = boxes.get(item.scBoxId ?? '');
    return {
        returnItemId: item.id,
        rmaNumber: item.returnOrder.rmaNumber,
        trackingNumber: item.returnOrder.trackingNumber,
        sku: item.sku,
        productName: item.productName,
        quantity: item.quantity,
        pcsPerQty: item.pcsPerQty,
        physicalPcs: item.physicalPcs,
        location: positionOf(item).label,
        receivedAt: item.returnOrder.handoverAt?.toISOString() ?? null,
        activeTicket: item.instructions[0]?.ticketNumber ?? null,
        ineligibleReason: reasonFor(item),
        /** Alasan tambahan yang hanya berlaku untuk QC Ulang. */
        reQcIneligibleReason: reQcReasonFor(item),
        box: contents?.box ?? null,
        /** RMA di box yang sama yang belum punya tiket, jadi harus ikut diberi instruksi. */
        boxWaiting: [...new Set(contents?.members.filter((m) => !m.ticket).map((m) => m.rmaNumber))],
    };
}
export type InstructionItemRow = ReturnType<typeof toItemRow>;

/** Barang tanpa tiket aktif yang menunggu instruksi RL. */
const waitingWhere: Prisma.ReturnItemWhereInput = {
    outboundReleasedAt: null,
    returnOrder: { isHandoverComplete: true, status: { not: 'CANCELLED' } },
    investigations: { none: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } } },
    instructions: { none: { status: { in: ACTIVE_INSTRUCTION_STATUSES } } },
    NOT: packageMissingWhere,
};

/** Yang sudah dinilai QC, jadi RL sudah bisa memutuskan. */
const gradedWaitingWhere = { ...waitingWhere, currentGrade: { not: null } } satisfies Prisma.ReturnItemWhereInput;

const ticketInclude = {
    returnItem: {
        select: {
            sku: true,
            productName: true,
            scBoxId: true,
            ...qtySelect,
            currentBin: { select: { code: true } },
            returnOrder: { select: { rmaNumber: true } },
        },
    },
    destinationBin: { select: { code: true } },
    createdBy: { select: { name: true } },
    handledBy: { select: { name: true } },
} satisfies Prisma.RlInstructionInclude;

/** Isi box dengan tiket yang akan dibuat dari file upload. */
const withProposed = (members: BoxMember[], proposed: Map<string, ParsedInstruction>): BoxMember[] =>
    members.map((m) => {
        const next = proposed.get(m.itemId);
        if (!next) return m;
        return {
            ...m,
            ticket: {
                type: next.type,
                status: 'OPEN',
                destinationName: next.destinationName,
                logisticsPartner: next.logisticsPartner,
                outboundAwb: next.outboundAwb,
                binCode: next.destinationBinCode.toUpperCase(),
            },
        };
    });

/** Jalankan pembuatan tiket. Unique index `activeKey` menolak barang yang baru saja diberi tiket user lain. */
async function createTickets<T>(create: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
        return await prisma.$transaction(create, { timeout: 60_000 });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new Error('Ada barang yang baru saja diberi tiket oleh user lain. Muat ulang lalu coba lagi.');
        }
        throw error;
    }
}

async function createInstructionsWithinTx(
    tx: Prisma.TransactionClient,
    instructions: ParsedInstruction[],
    userId: string,
    auditAction: 'RL_INSTRUCTION_CREATED' | 'RE_QC_REQUESTED'
) {
    const ids = instructions.map((i) => i.returnItemId);
    // Status HOLD dibaca setelah terkunci, supaya konfirmasi terima yang sedang berjalan tidak terlewat.
    await lockOrdersOfItems(tx, ids);
    const items = await tx.returnItem.findMany({ where: { id: { in: ids } }, include: itemInclude });
    const byId = new Map(items.map((i) => [i.id, i]));
    const created: string[] = [];
    let releasedCount = 0;

    for (const data of instructions) {
        const item = byId.get(data.returnItemId);
        if (!item) throw new Error('Barang tidak ditemukan.');
        const label = `${item.returnOrder.rmaNumber} / ${item.sku}`;
        const reason = reasonFor(item) ?? (data.type === 'RE_QC' ? reQcReasonFor(item) : null);
        if (reason) throw new Error(`${label}: ${reason}`);

        let destinationBinId: string | null = null;
        if (data.type === 'RELOCATION') {
            const bin = await tx.inventoryBin.findFirst({
                where: { code: { equals: data.destinationBinCode, mode: 'insensitive' } },
            });
            if (!bin) throw new Error(`${label}: bin "${data.destinationBinCode}" tidak ditemukan.`);
            if (bin.id === item.currentBinId) throw new Error(`${label}: barang sudah ada di bin ${bin.code}.`);
            destinationBinId = bin.id;
        }

        const ticketNumber = `TKT-${wibDateStamp()}-${randomUUID().slice(0, 6).toUpperCase()}`;
        const ticket = await tx.rlInstruction.create({
            data: {
                ticketNumber,
                returnItemId: item.id,
                activeKey: item.id,
                type: data.type,
                destinationName: data.destinationName || null,
                scheduledDate: data.scheduledDate ? new Date(data.scheduledDate) : null,
                destinationBinId,
                reason: data.reason || null,
                logisticsPartner: data.logisticsPartner || null,
                outboundAwb: data.outboundAwb || null,
                createdById: userId,
            },
        });
        await tx.auditLog.create({
            data: {
                entityType: 'ReturnItem',
                entityId: item.id,
                action: auditAction,
                newState: { ticketNumber, type: data.type },
                performedById: userId,
            },
        });
        if (await releaseHoldWithinTx(tx, item, ticket, userId)) releasedCount += 1;
        created.push(ticket.ticketNumber);
    }
    await assertBoxTickets(tx, ids);
    return { tickets: created, releasedCount };
}

/** Barang yang harus diberi tiket bila QC Ulang diminta dari paket susulan ini; yang pertama adalah barang RMA-nya sendiri. */
async function loadReQcRequest(db: Prisma.TransactionClient, shipmentId: string) {
    const shipment = await db.returnShipment.findUnique({
        where: { id: shipmentId },
        select: {
            returnOrder: {
                select: {
                    rmaNumber: true,
                    shipments: qcLockOrderSelect.shipments,
                    returnItems: { orderBy: { createdAt: 'asc' }, include: itemInclude },
                },
            },
        },
    });
    const order = shipment?.returnOrder;
    const item = order && currentItemsFirst(order.returnItems)[0];
    const arrival = order?.shipments.find((s) => s.id === shipmentId);
    if (!item || !arrival) throw new Error('Paket susulan tidak ditemukan. Muat ulang halaman.');

    const members = (await loadBoxes([item], db)).get(item.scBoxId ?? '')?.members ?? [];
    const boxmates = members.filter((m) => m.itemId !== item.id);
    const problem =
        requestArrivalProblem(arrival, order, item.id) ??
        requestItemProblem({ ticket: item.instructions[0] ?? null, ineligibleReason: reasonFor(item) ?? reQcReasonFor(item), boxmates });
    return {
        problem,
        itemIds: [item.id, ...boxmates.map((m) => m.itemId)],
        tickets: [
            { itemId: item.id, rmaNumber: order.rmaNumber },
            ...boxmates.filter((m) => !m.ticket).map(({ itemId, rmaNumber }) => ({ itemId, rmaNumber })),
        ],
    };
}

export class RlInstructionService {
    /** Cari barang berdasarkan No RMA atau AWB. */
    static async searchItems(query: string) {
        const q = query.trim();
        if (q.length < 3) return [];
        const items = await prisma.returnItem.findMany({
            where: {
                returnOrder: {
                    OR: [
                        { rmaNumber: { contains: q, mode: 'insensitive' } },
                        { trackingNumber: { contains: q, mode: 'insensitive' } },
                        { shipments: { some: { trackingNumber: { contains: q, mode: 'insensitive' } } } },
                    ],
                },
            },
            take: 100,
            orderBy: { createdAt: 'asc' },
            include: itemInclude,
        });
        const boxes = await loadBoxes(items);
        // Isi box yang lain ikut ditampilkan, karena instruksinya harus sama.
        const boxmates = await prisma.returnItem.findMany({
            where: { scBoxId: { in: [...boxes.keys()] }, id: { notIn: items.map((i) => i.id) } },
            orderBy: { createdAt: 'asc' },
            include: itemInclude,
        });
        return [...items, ...boxmates].map((item) => toItemRow(item, boxes));
    }

    /** Barang di gudang yang belum punya instruksi, paling lama mengendap di atas. */
    static async getWaitingItems({ gradedOnly = false, take = 200 } = {}) {
        const where = gradedOnly ? gradedWaitingWhere : waitingWhere;
        const [items, total] = await Promise.all([
            prisma.returnItem.findMany({
                where,
                take,
                orderBy: [{ returnOrder: { handoverAt: 'asc' } }, { createdAt: 'asc' }],
                include: itemInclude,
            }),
            prisma.returnItem.count({ where }),
        ]);
        const boxes = await loadBoxes(items);
        return { items: items.map((item) => toItemRow(item, boxes)), total };
    }

    /** Barang yang sudah dinilai QC dan menunggu instruksi, untuk Task (Issue #117). */
    static async getGradedWaiting() {
        const items = await prisma.returnItem.findMany({
            where: gradedWaitingWhere,
            select: {
                outboundReconciliationStatus: true,
                outboundHoldAt: true,
                inspectionRecords: { orderBy: { inspectedAt: 'desc' }, take: 1, select: { inspectedAt: true } },
                instructions: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, closedAt: true } },
            },
        });
        return items.map((item) => {
            const lastTicket = item.instructions[0];
            const held = item.outboundReconciliationStatus.startsWith('HOLD');
            return {
                held,
                rejectedBySc: lastTicket?.status === 'REJECTED',
                since: latestOf(item.inspectionRecords[0]?.inspectedAt, lastTicket?.closedAt, held ? item.outboundHoldAt : null),
            };
        });
    }

    /** Tiket terbaru. Yang masih aktif selalu ikut walaupun sudah lama. */
    static async getTickets(take = 500) {
        const [recent, active] = await Promise.all([
            prisma.rlInstruction.findMany({ orderBy: { createdAt: 'desc' }, take, include: ticketInclude }),
            prisma.rlInstruction.findMany({
                where: { status: { in: ACTIVE_INSTRUCTION_STATUSES } },
                orderBy: { createdAt: 'desc' },
                include: ticketInclude,
            }),
        ]);
        const boxes = await loadBoxes(active.map((t) => t.returnItem));
        return [...new Map([...recent, ...active].map((t) => [t.id, t])).values()].map((t) => {
            const contents = ACTIVE_INSTRUCTION_STATUSES.includes(t.status) ? boxes.get(t.returnItem.scBoxId ?? '') : undefined;
            return { ...t, box: contents?.box ?? null, boxProblem: contents ? boxTicketProblem(contents.members) : null };
        });
    }

    /**
     * Antrean kerja SC. Izin keluar untuk barang yang sudah di jalur Packer tidak butuh tugas SC.
     */
    static async getScQueue() {
        const tickets = await prisma.rlInstruction.findMany({
            where: {
                status: { in: ACTIVE_INSTRUCTION_STATUSES },
                NOT: { type: { in: [...SHIPPING_TYPES] }, returnItem: { packingStatus: { not: 'NOT_APPLICABLE' } } },
            },
            orderBy: [{ scheduledDate: 'asc' }, { createdAt: 'asc' }],
            include: ticketInclude,
        });
        const items = await prisma.returnItem.findMany({
            where: { id: { in: tickets.map((t) => t.returnItemId) } },
            include: itemInclude,
        });
        const byId = new Map(items.map((i) => [i.id, i]));
        const boxes = await loadBoxes(items);
        return tickets.map((t) => {
            const item = byId.get(t.returnItemId);
            const contents = boxes.get(item?.scBoxId ?? '');
            return {
                ...t,
                box: contents?.box ?? null,
                boxProblem: contents ? boxWorkProblem(contents.members) : null,
                inStorage: item !== undefined && positionOf(item).stage === 'STORED',
                /** Sejak kapan bisa dikerjakan, bila barangnya ada di rak. */
                readySince: latestOf(t.handledAt, item?.dispositionActions[0]?.executedAt),
            };
        });
    }

    /**
     * Tiket untuk layar pengambilan barang QC ulang. Tiket jenis lain dan yang baru ditutup ikut dibaca supaya
     * barang yang salah diambil bisa dijelaskan alasannya.
     */
    static async getReQcTickets(now: Date = new Date()): Promise<ReQcTicket[]> {
        const tickets = await prisma.rlInstruction.findMany({
            where: {
                OR: [
                    { status: { in: ACTIVE_INSTRUCTION_STATUSES } },
                    { type: 'RE_QC', closedAt: { gte: new Date(now.getTime() - CLOSED_TICKET_DAYS * 86_400_000) } },
                ],
            },
            orderBy: { createdAt: 'desc' },
            include: { returnItem: { include: itemInclude } },
        });
        const boxes = await loadBoxes(tickets.map((t) => t.returnItem));
        return tickets.map(({ returnItem: item, ...t }) => ({
            ticketId: t.id,
            ticketNumber: t.ticketNumber,
            type: t.type,
            status: t.status,
            sentToQcAt: t.sentToQcAt,
            position: positionOf(item),
            rmaNumber: item.returnOrder.rmaNumber,
            awbs: awbsOf(item.returnOrder),
            sku: item.sku,
            productName: item.productName,
            quantity: item.quantity,
            pcsPerQty: item.pcsPerQty,
            physicalPcs: item.physicalPcs,
            binCode: item.currentBin?.code ?? null,
            reason: t.reason,
            box: boxes.get(item.scBoxId ?? '')?.box ?? null,
            investigationId: item.investigations.find((i) => i.source === 'PICKING' && i.status !== 'CLOSED_LOST')?.id ?? null,
        }));
    }

    /** Buat tiket. Semua berhasil atau semua batal. Instruksi kirim sekaligus melepas barang yang HOLD di Outbound. */
    static async createInstructions(input: unknown, userId: string, role?: string | null) {
        if (!canManageInstruction(role)) throw new Error('Hanya tim Reverse Logistic yang dapat membuat instruksi.');
        const { instructions } = createInstructionsSchema.parse(input);

        const ids = instructions.map((i) => i.returnItemId);
        if (new Set(ids).size !== ids.length) throw new Error('Satu barang tidak boleh muncul dua kali.');
        return await createTickets((tx) => createInstructionsWithinTx(tx, instructions, userId, 'RL_INSTRUCTION_CREATED'));
    }

    /** Yang ditampilkan di form paket susulan sebelum QC Ulang diminta (Issue #135). */
    static async getReQcRequest(shipmentId: string): Promise<ReQcRequestOption> {
        const { problem, tickets } = await loadReQcRequest(prisma, shipmentId);
        return { problem, boxmates: [...new Set(tickets.slice(1).map((t) => t.rmaNumber))] };
    }

    /**
     * QC meminta barang pertama diturunkan untuk diperiksa bersama paket susulannya (Issue #135). Tiketnya langsung ke
     * SC tanpa persetujuan RL, karena barangnya belum dikirim ke mana-mana.
     */
    static async requestReQc(input: unknown, userId: string, role?: string | null) {
        if (!canInspect(role)) throw new Error(REQUEST_RE_QC_ROLE_MESSAGE);
        const { shipmentId, reason } = reQcRequestSchema.parse(input);

        return await createTickets(async (tx) => {
            const { itemIds } = await loadReQcRequest(tx, shipmentId);
            await lockOrdersOfItems(tx, itemIds);
            // Dibaca ulang setelah terkunci: tiket RL atau hasil QC bisa baru saja masuk.
            const { problem, tickets } = await loadReQcRequest(tx, shipmentId);
            if (problem) throw new Error(problem);
            const instructions = tickets.map((t) => instructionInputSchema.parse({ returnItemId: t.itemId, type: 'RE_QC', reason }));
            return await createInstructionsWithinTx(tx, instructions, userId, 'RE_QC_REQUESTED');
        });
    }

    /** Cocokkan baris file upload dengan barang. Tidak menulis apa pun. */
    static async previewImport(rows: ImportRow[]) {
        const rmaNumbers = [...new Set(rows.filter((r) => !r.error).map((r) => r.rmaNumber))];
        const [items, bins] = await Promise.all([
            prisma.returnItem.findMany({
                where: { returnOrder: { OR: rmaNumbers.map((n) => ({ rmaNumber: { equals: n, mode: 'insensitive' as const } })) } },
                include: itemInclude,
            }),
            prisma.inventoryBin.findMany({ select: { id: true, code: true } }),
        ]);

        const valid: { row: number; label: string; instruction: ParsedInstruction }[] = [];
        const errors: { row: number; rmaNumber: string; message: string }[] = [];
        const taken = new Set<string>();

        for (const r of rows) {
            const fail = (message: string) => errors.push({ row: r.row, rmaNumber: r.rmaNumber, message });
            if (r.error) {
                fail(r.error);
                continue;
            }
            const matches = matchImportRow(items, r);
            if (matches.length === 0) {
                fail(r.sku ? `SKU ${r.sku} tidak ada di RMA ini.` : 'RMA tidak ditemukan atau belum punya data barang.');
                continue;
            }
            for (const item of matches) {
                const label = `${item.returnOrder.rmaNumber} / ${item.sku}`;
                const parsed = instructionInputSchema.safeParse({
                    returnItemId: item.id,
                    type: r.type,
                    destinationName: r.destinationName,
                    scheduledDate: r.scheduledDate,
                    destinationBinCode: r.destinationBinCode,
                    reason: r.reason,
                    logisticsPartner: r.logisticsPartner,
                    outboundAwb: r.outboundAwb,
                });
                const bin = bins.find((b) => b.code.toLowerCase() === r.destinationBinCode.toLowerCase());
                const problem = taken.has(item.id)
                    ? 'Barang ini sudah ada di baris sebelumnya.'
                    : reasonFor(item) ??
                      (r.type === 'RE_QC' ? reQcReasonFor(item) : null) ??
                      (!parsed.success
                          ? parsed.error.issues[0].message
                          : r.type === 'RELOCATION' && !bin
                            ? `Bin "${r.destinationBinCode}" tidak ditemukan.`
                            : r.type === 'RELOCATION' && bin?.id === item.currentBinId
                              ? 'Barang sudah ada di bin tujuan.'
                              : null);
                if (problem || !parsed.success) {
                    fail(`${item.sku}: ${problem}`);
                    continue;
                }
                taken.add(item.id);
                valid.push({ row: r.row, label, instruction: parsed.data });
            }
        }

        // Satu box diperiksa setelah semua baris terbaca, karena isinya bisa tersebar di beberapa baris (Issue #123).
        const boxes = await loadBoxes(items);
        const proposed = new Map(valid.map((v) => [v.instruction.returnItemId, v.instruction]));
        const boxOf = new Map(items.map((i) => [i.id, i.scBoxId]));
        const problems = new Map([...boxes].map(([id, { members }]) => [id, boxTicketProblem(withProposed(members, proposed))]));
        const problemOf = (v: (typeof valid)[number]) => problems.get(boxOf.get(v.instruction.returnItemId) ?? '') ?? null;
        for (const v of valid) {
            const message = problemOf(v);
            if (message) errors.push({ row: v.row, rmaNumber: v.label.split(' / ')[0], message });
        }
        return { valid: valid.filter((v) => !problemOf(v)), errors: errors.sort((a, b) => a.row - b.row) };
    }

    /** RL membatalkan tiket, atau SC menerima/menolaknya. */
    static async performAction(ticketId: string, input: unknown, userId: string, role?: string | null) {
        const action = instructionActionSchema.parse(input);
        const byRl = action.action === 'CANCEL' || action.action === 'UPDATE_SHIPPING';
        const allowed = byRl ? canManageInstruction(role) : canHandleInstruction(role);
        if (!allowed) throw new Error('Peran Anda tidak diizinkan melakukan aksi ini.');
        if (action.action === 'UPDATE_SHIPPING') return RlInstructionService.updateShipping(ticketId, action, userId);

        const now = new Date();
        const change = {
            CANCEL: { from: ACTIVE_INSTRUCTION_STATUSES, data: { status: 'CANCELLED' as const, activeKey: null, closedById: userId, closedAt: now } },
            ACCEPT: { from: ['OPEN' as const], data: { status: 'IN_PROGRESS' as const, handledById: userId, handledAt: now } },
            REJECT: {
                from: ['OPEN' as const],
                data: {
                    status: 'REJECTED' as const,
                    activeKey: null,
                    handledById: userId,
                    handledAt: now,
                    closedById: userId,
                    closedAt: now,
                    rejectReason: action.action === 'REJECT' ? action.reason : null,
                },
            },
        }[action.action];

        return await prisma.$transaction(async (tx) => {
            // Syarat status ada di klausa update supaya dua user tidak saling menimpa.
            const { count } = await tx.rlInstruction.updateMany({
                // Tiket yang fisiknya sudah di QC tidak boleh dibatalkan di tengah jalan.
                where: { id: ticketId, status: { in: change.from }, ...(action.action === 'CANCEL' ? { sentToQcAt: null } : {}) },
                data: change.data,
            });
            if (count === 0) throw new Error('Tiket tidak ditemukan atau statusnya sudah berubah. Muat ulang halaman.');

            const ticket = await tx.rlInstruction.findUniqueOrThrow({ where: { id: ticketId } });
            await tx.auditLog.create({
                data: {
                    entityType: 'ReturnItem',
                    entityId: ticket.returnItemId,
                    action: `RL_INSTRUCTION_${change.data.status}`,
                    newState: { ticketNumber: ticket.ticketNumber, reason: ticket.rejectReason },
                    performedById: userId,
                },
            });
            return ticket;
        });
    }

    /** RL melengkapi logistik, AWB, dan tanggal pickup pada tiket yang masih aktif. */
    private static async updateShipping(
        ticketId: string,
        input: Extract<InstructionAction, { action: 'UPDATE_SHIPPING' }>,
        userId: string
    ) {
        return await prisma.$transaction(async (tx) => {
            const before = await tx.rlInstruction.findUnique({ where: { id: ticketId } });
            if (!before || !isShippingType(before.type)) throw new Error('Tiket pengiriman tidak ditemukan.');
            const problem = pickupDateProblem(input.scheduledDate, before.scheduledDate);
            if (problem) throw new Error(problem);

            const data = {
                scheduledDate: new Date(input.scheduledDate),
                logisticsPartner: input.logisticsPartner || null,
                outboundAwb: input.outboundAwb || null,
            };
            const { count } = await tx.rlInstruction.updateMany({
                where: { id: ticketId, status: { in: ACTIVE_INSTRUCTION_STATUSES } },
                data,
            });
            if (count === 0) throw new Error('Tiket sudah ditutup. Muat ulang halaman.');

            await tx.auditLog.create({
                data: {
                    entityType: 'ReturnItem',
                    entityId: before.returnItemId,
                    action: 'RL_INSTRUCTION_UPDATED',
                    previousState: {
                        scheduledDate: before.scheduledDate?.toISOString() ?? null,
                        logisticsPartner: before.logisticsPartner,
                        outboundAwb: before.outboundAwb,
                    },
                    newState: {
                        ticketNumber: before.ticketNumber,
                        ...data,
                        scheduledDate: data.scheduledDate.toISOString(),
                    },
                    performedById: userId,
                },
            });
            return { ...before, ...data };
        });
    }
}
