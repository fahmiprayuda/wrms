import { latestOf } from '@/lib/age';
import { positionInclude, positionOf, type PositionedItem } from '@/services/inventory-service';
import { randomUUID } from 'node:crypto';
import { Prisma, type BinType } from '@prisma/client';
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
    isRejectedRlTicket,
    isShippingType,
    needsInstruction,
    pickupDateProblem,
    reQcIneligibleReason,
    sharedAwbProblem,
    type InstructionAction,
    type ParsedInstruction,
    instructionInputSchema,
} from '@/lib/rl-instruction';
import { canInspect } from '@/lib/qc-form';
import { arrivalLabel, itemOfForm, qcFormName } from '@/lib/qc-form-name';
import { currentItems } from '@/lib/qc-result';
import { mergeWait } from '@/lib/re-qc-coverage';
import type { ReQcTicket } from '@/lib/re-qc-picking';
import {
    REQUEST_RE_QC_ROLE_MESSAGE,
    reQcRequestSchema,
    requestArrivalProblem,
    requestItemProblem,
    type ReQcTarget,
} from '@/lib/re-qc-request';
import { sameStorageClaim, sameStorageProblem } from '@/lib/same-storage';
import { awbsOfItem } from '@/lib/shared-awb';
import { ALL_STOCK, URGENT } from '@/lib/rl-selection';
import { storageLabel, TRANSIT_BIN_TYPES } from '@/lib/storage';
import { matchImportRow, type ImportRow } from '@/lib/rl-instruction-xlsx';
import { packageCaseStatus } from '@/lib/investigation';
import { originLabel, originSelect } from '@/lib/package-content';
import { BLOCKING_INVESTIGATION_STATUSES, packageMissingWhere } from '@/services/investigation-service';
import { releaseHoldWithinTx } from '@/services/outbound-handover-service';
import { qcLockOrderSelect } from '@/services/qc-result-service';
import { lockOrdersOfItems } from '@/lib/row-lock';
import { assertStorageFree, loadStorageClaims } from '@/services/same-storage-service';
import { boxTicketProblem, boxWorkProblem, type BoxMember } from '@/lib/sc-box';
import { assertBoxTickets, loadBoxes, type BoxContents } from '@/services/sc-box-service';

const itemInclude = positionInclude;
const CLOSED_TICKET_DAYS = 7;
const STOCK_PAGE_SIZE = 50;
const MIN_SEARCH_LENGTH = 3;

type ItemWithContext = PositionedItem;

function reasonFor(item: ItemWithContext) {
    if (item.mergedIntoId) return 'Barang sudah disatukan dengan barang lain lewat QC Ulang.';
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
        /** Keterangan untuk barang dari paket susulan (Issue #139). */
        origin: originLabel(item),
        trackingNumber: awbsOfItem(item)[0],
        sku: item.sku,
        productName: item.productName,
        quantity: item.quantity,
        pcsPerQty: item.pcsPerQty,
        physicalPcs: item.physicalPcs,
        location: positionOf(item).label,
        storage: storageLabel(item.currentBin),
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
export type StockPage = Awaited<ReturnType<typeof RlInstructionService.getStock>>;

/** Barang tanpa tiket aktif yang menunggu instruksi RL. */
const waitingWhere: Prisma.ReturnItemWhereInput = {
    outboundReleasedAt: null,
    mergedIntoId: null,
    returnOrder: { isHandoverComplete: true, status: { not: 'CANCELLED' } },
    investigations: { none: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } } },
    instructions: { none: { status: { in: ACTIVE_INSTRUCTION_STATUSES } } },
    NOT: packageMissingWhere,
};

/** Stok yang bisa dipilih RL: tersimpan di rak dan belum punya instruksi (Issue #141). */
const stockWhere = (binType?: BinType): Prisma.ReturnItemWhereInput => ({
    ...waitingWhere,
    packingStatus: 'NOT_APPLICABLE',
    currentBin: { binType: binType ?? { notIn: [...TRANSIT_BIN_TYPES] } },
});

/** Pencarian mencakup semua posisi, supaya barang yang tidak bisa diberi instruksi terlihat alasannya. */
const searchWhere = (q: string): Prisma.ReturnItemWhereInput => {
    const contains = { contains: q, mode: 'insensitive' as const };
    return {
        mergedIntoId: null,
        returnOrder: {
            OR: [{ rmaNumber: contains }, { trackingNumber: contains }, { shipments: { some: { trackingNumber: contains } } }],
        },
    };
};

const ticketInclude = {
    returnItem: {
        select: {
            sku: true,
            productName: true,
            scBoxId: true,
            ...qtySelect,
            ...originSelect,
            currentBin: { select: { code: true, binType: true } },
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
    const awbProblem = sharedAwbProblem(
        instructions.map((i) => ({ rmaNumber: byId.get(i.returnItemId)?.returnOrder.rmaNumber ?? '', outboundAwb: i.outboundAwb }))
    );
    if (awbProblem) throw new Error(awbProblem);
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
            await assertStorageFree(tx, { ...item, rmaNumber: item.returnOrder.rmaNumber }, bin.binType);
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

/** Barang RMA ini yang bisa diturunkan dari rak untuk disatukan dengan barang di form QC lain. */
async function loadReQcItems(db: Prisma.TransactionClient, returnOrderId: string) {
    const order = await db.returnOrder.findUnique({
        where: { id: returnOrderId },
        select: {
            shipments: qcLockOrderSelect.shipments,
            returnItems: { orderBy: { createdAt: 'asc' }, include: itemInclude },
        },
    });
    if (!order) throw new Error('RMA tidak ditemukan. Muat ulang halaman.');

    const candidates = currentItems(order.returnItems).filter(
        (i) => i.currentGrade && !i.outboundReleasedAt && i.packingStatus === 'NOT_APPLICABLE' && positionOf(i).stage !== 'LOST'
    );
    const boxes = await loadBoxes(candidates, db);
    return {
        shipments: order.shipments,
        items: order.returnItems,
        candidates: candidates.map((item) => {
            const ticket = item.instructions[0] ?? null;
            const members = boxes.get(item.scBoxId ?? '')?.members ?? [];
            const boxmates = members.filter((m) => m.itemId !== item.id);
            return {
                item,
                ticket,
                boxmates,
                problem: requestItemProblem({
                    ticket,
                    ineligibleReason: reasonFor(item) ?? reQcReasonFor(item),
                    merging: item.instructions.some((t) => mergeWait(t.reQcShipment) !== null),
                    boxmates,
                }),
            };
        }),
    };
}

/** Form yang meminta QC Ulang beserta barang yang diminta turun. */
async function loadReQcRequest(db: Prisma.TransactionClient, shipmentId: string, returnItemId: string) {
    const shipment = await db.returnShipment.findUnique({ where: { id: shipmentId }, select: { returnOrderId: true } });
    if (!shipment) throw new Error('Form QC tidak ditemukan. Muat ulang halaman.');
    const { shipments, items, candidates } = await loadReQcItems(db, shipment.returnOrderId);
    const arrival = shipments.find((s) => s.id === shipmentId)!;
    const target = candidates.find((c) => c.item.id === returnItemId);
    if (!target || itemOfForm(items, arrival)?.id === returnItemId) {
        throw new Error('Barang yang diminta turun tidak ada di storage. Muat ulang halaman.');
    }
    return { orderId: shipment.returnOrderId, arrival, target, problem: requestArrivalProblem(arrival) ?? target.problem };
}

export class RlInstructionService {
    /**
     * Daftar untuk memilih barang yang akan diberi instruksi (Issue #141), paling lama mengendap di atas.
     * `view` adalah jenis storage, `ALL_STOCK`, atau `URGENT`, dan diabaikan saat ada pencarian.
     */
    static async getStock({ query = '', view = ALL_STOCK, page = 1 }: { query?: string; view?: string; page?: number }) {
        const q = query.trim().length < MIN_SEARCH_LENGTH ? '' : query.trim();
        const [perBin, urgent] = await Promise.all([
            prisma.returnItem.groupBy({ by: ['currentBinId'], where: stockWhere(), _count: { _all: true } }),
            RlInstructionService.getUrgentItems(),
        ]);
        const bins = await prisma.inventoryBin.findMany({
            where: { id: { in: perBin.flatMap((b) => b.currentBinId ?? []) } },
            select: { id: true, binType: true },
        });
        const counts: Record<string, number> = { [ALL_STOCK]: 0, [URGENT]: urgent.length };
        for (const { currentBinId, _count } of perBin) {
            const type = bins.find((b) => b.id === currentBinId)!.binType;
            counts[type] = (counts[type] ?? 0) + _count._all;
            counts[ALL_STOCK] += _count._all;
        }

        const where = q
            ? searchWhere(q)
            : view === URGENT
              ? { id: { in: urgent.map((i) => i.id) } }
              : stockWhere(view === ALL_STOCK ? undefined : (view as BinType));
        const total = await prisma.returnItem.count({ where });
        const pageCount = Math.max(1, Math.ceil(total / STOCK_PAGE_SIZE));
        const current = Math.min(Math.max(1, Math.trunc(page) || 1), pageCount);
        const items = await prisma.returnItem.findMany({
            where,
            orderBy: [{ returnOrder: { handoverAt: 'asc' } }, { createdAt: 'asc' }, { id: 'asc' }],
            skip: (current - 1) * STOCK_PAGE_SIZE,
            take: STOCK_PAGE_SIZE,
            include: itemInclude,
        });
        const boxes = await loadBoxes(items);
        // Isi box yang lain ikut ditampilkan walaupun ada di halaman berikutnya, karena instruksinya harus sama.
        const boxmates = await prisma.returnItem.findMany({
            where: { scBoxId: { in: [...boxes.keys()] }, id: { notIn: items.map((i) => i.id) } },
            orderBy: { createdAt: 'asc' },
            include: itemInclude,
        });
        const rejectReasons = new Map(urgent.map((i) => [i.id, i.rejectReason]));
        const rows = [...items, ...boxmates].map((item) => ({
            ...toItemRow(item, boxes),
            /** Alasan SC menolak tiket sebelumnya. */
            rejectReason: rejectReasons.get(item.id) ?? null,
        }));
        return {
            rows: [...new Set(rows.flatMap((row) => (row.box ? rows.filter((r) => r.box?.id === row.box!.id) : [row])))],
            counts,
            total,
            page: current,
            pageCount,
        };
    }

    /** Barang yang berhenti karena menunggu RL, untuk Task dan filter Butuh instruksi (Issue #117, #141). */
    static async getUrgentItems() {
        const items = await prisma.returnItem.findMany({
            where: {
                ...waitingWhere,
                currentGrade: { not: null },
                // Mempersempit query saja; keputusannya di `needsInstruction`, yang hanya melihat tiket terakhir.
                OR: [{ packingStatus: { not: 'NOT_APPLICABLE' } }, { instructions: { some: { status: 'REJECTED' } } }],
            },
            select: {
                id: true,
                packingStatus: true,
                outboundReconciliationStatus: true,
                outboundHoldAt: true,
                inspectionRecords: { orderBy: { inspectedAt: 'desc' }, take: 1, select: { inspectedAt: true } },
                instructions: {
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                    select: { status: true, closedAt: true, rejectReason: true, createdBy: { select: { role: true } } },
                },
            },
        });
        return items.flatMap(({ id, packingStatus, instructions: [last], ...item }) => {
            const lastTicket = last ? { status: last.status, createdByRole: last.createdBy.role } : null;
            if (!needsInstruction({ packingStatus, lastTicket })) return [];
            const held = item.outboundReconciliationStatus.startsWith('HOLD');
            const rejectedBySc = isRejectedRlTicket(lastTicket);
            return {
                id,
                held,
                rejectedBySc,
                rejectReason: rejectedBySc ? last.rejectReason : null,
                since: latestOf(item.inspectionRecords[0]?.inspectedAt, last?.closedAt, held ? item.outboundHoldAt : null),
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
            origin: originLabel(item),
            storage: storageLabel(item.currentBin),
            awbs: awbsOfItem(item),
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

    /** Barang RMA ini yang bisa diminta turun dari form QC, beserta alasannya bila belum bisa (Issue #135, #139). */
    static async getReQcTargets(returnOrderId: string): Promise<ReQcTarget[]> {
        const { shipments, candidates } = await loadReQcItems(prisma, returnOrderId);
        return candidates.map(({ item, ticket, boxmates, problem }) => {
            const storage = storageLabel(item.currentBin);
            return {
                returnItemId: item.id,
                place: storage ? `${storage} (rak ${item.currentBin!.code})` : positionOf(item).label,
                arrival: arrivalLabel(shipments.find((s) => s.id === item.arrivalId)),
                quantity: item.quantity,
                problem,
                ticketNumber: ticket?.type === 'RE_QC' ? ticket.ticketNumber : null,
                boxmates: [...new Set(boxmates.map((m) => m.rmaNumber))],
            };
        });
    }

    /**
     * QC meminta barang di rak diturunkan untuk disatukan dengan barang di form ini (Issue #135). Tiketnya langsung ke
     * SC tanpa persetujuan RL, karena barangnya belum dikirim ke mana-mana. Form ini menunggu tiket itu (Issue #139).
     */
    static async requestReQc(input: unknown, userId: string, role?: string | null) {
        if (!canInspect(role)) throw new Error(REQUEST_RE_QC_ROLE_MESSAGE);
        const { shipmentId, returnItemId, reason } = reQcRequestSchema.parse(input);

        return await createTickets(async (tx) => {
            const before = await loadReQcRequest(tx, shipmentId, returnItemId);
            await lockOrdersOfItems(tx, [returnItemId, ...before.target.boxmates.map((m) => m.itemId)]);
            // Dibaca ulang setelah terkunci: tiket RL atau hasil QC bisa baru saja masuk.
            const { orderId, arrival, target, problem } = await loadReQcRequest(tx, shipmentId, returnItemId);
            if (problem) throw new Error(problem);

            let tickets = target.ticket ? [target.ticket.ticketNumber] : [];
            if (!target.ticket) {
                const ids = [returnItemId, ...target.boxmates.filter((m) => !m.ticket).map((m) => m.itemId)];
                const instructions = ids.map((id) => instructionInputSchema.parse({ returnItemId: id, type: 'RE_QC', reason }));
                ({ tickets } = await createInstructionsWithinTx(tx, instructions, userId, 'RE_QC_REQUESTED'));
            }
            const ticket = await tx.rlInstruction.findUniqueOrThrow({ where: { activeKey: returnItemId }, select: { id: true, ticketNumber: true } });
            await tx.returnShipment.updateMany({
                // Form yang menunggu barang di putaran ini ikut menunggu tiket yang baru.
                where: { OR: [{ id: shipmentId }, ...(arrival.rlInstructionId ? [{ mergeTicketId: arrival.rlInstructionId }] : [])] },
                data: { mergeTicketId: ticket.id },
            });
            await tx.auditLog.create({
                data: {
                    entityType: 'ReturnOrder',
                    entityId: orderId,
                    action: 'RE_QC_MERGE_REQUESTED',
                    newState: { ticketNumber: ticket.ticketNumber, form: qcFormName(arrival), reason },
                    performedById: userId,
                },
            });
            return { tickets };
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
            prisma.inventoryBin.findMany({ select: { id: true, code: true, binType: true } }),
        ]);

        const claims = await loadStorageClaims(prisma, [...new Set(items.map((i) => i.returnOrderId))]);

        const valid: { row: number; label: string; instruction: ParsedInstruction }[] = [];
        const errors: { row: number; rmaNumber: string; message: string }[] = [];
        const taken = new Set<string>();

        for (const r of rows) {
            const fail = (message: string) => errors.push({ row: r.row, rmaNumber: r.rmaNumber, message });
            if (r.error) {
                fail(r.error);
                continue;
            }
            const match = matchImportRow(items, r);
            if ('problem' in match) {
                fail(match.problem);
                continue;
            }
            for (const item of match.items) {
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
                const orderClaims = claims.get(item.returnOrderId) ?? [];
                const sameStorage = r.type === 'RELOCATION' && sameStorageClaim(orderClaims, bin?.binType, { itemIds: [item.id], arrivalId: item.arrivalId });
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
                              : sameStorage
                                ? sameStorageProblem(item.returnOrder.rmaNumber, sameStorage)
                                : null);
                if (problem || !parsed.success) {
                    fail(`${item.sku}: ${problem}`);
                    continue;
                }
                taken.add(item.id);
                if (r.type === 'RELOCATION' && bin) {
                    // Baris berikutnya untuk RMA yang sama ikut melihat tujuan baris ini.
                    const claim = { itemId: item.id, arrivalId: item.arrivalId, binType: bin.binType, binCode: null, position: positionOf(item).label, ticketNumber: `baris ${r.row}` };
                    claims.set(item.returnOrderId, [...orderClaims, claim]);
                }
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
