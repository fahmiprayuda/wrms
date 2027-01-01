/** Tanda RMA yang masih satu box fisik di Stock Control (Issue #123). Satu-satunya yang menulis `scBoxId`. */
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { ACTIVE_INSTRUCTION_STATUSES } from '@/lib/rl-instruction';
import { prisma } from '@/lib/prisma';
import { lockOrdersOfItems } from '@/lib/row-lock';
import { boxesOf, boxTicketProblem, changeBoxSchema, sameRmaInBoxProblem, scPlace, type BoxMember, type ScBox } from '@/lib/sc-box';

type Tx = Prisma.TransactionClient;

const memberSelect = {
    id: true,
    scBoxId: true,
    currentBinId: true,
    currentBin: { select: { code: true } },
    returnOrderId: true,
    returnOrder: { select: { rmaNumber: true } },
    instructions: {
        where: { status: { in: ACTIVE_INSTRUCTION_STATUSES } },
        take: 1,
        select: {
            id: true,
            type: true,
            status: true,
            destinationName: true,
            logisticsPartner: true,
            outboundAwb: true,
            destinationBin: { select: { code: true } },
        },
    },
} satisfies Prisma.ReturnItemSelect;
type MemberRow = Prisma.ReturnItemGetPayload<{ select: typeof memberSelect }>;

const membersOf = (tx: Tx, boxIds: string[]) =>
    tx.returnItem.findMany({ where: { scBoxId: { in: boxIds } }, orderBy: { id: 'asc' }, select: memberSelect });

const toMember = ({ id, returnOrder, instructions: [ticket] }: MemberRow): BoxMember => ({
    itemId: id,
    rmaNumber: returnOrder.rmaNumber,
    ticket: ticket ? { ...ticket, binCode: ticket.destinationBin?.code ?? null } : null,
});

const boxIdsOf = (rows: { scBoxId: string | null }[]) => [...new Set(rows.flatMap((r) => r.scBoxId ?? []))];

export interface BoxContents {
    box: ScBox;
    members: BoxMember[];
}

/** Isi box dari barang-barang ini, per kunci box. */
export async function loadBoxes(rows: { scBoxId: string | null }[], tx: Tx = prisma): Promise<Map<string, BoxContents>> {
    const ids = boxIdsOf(rows);
    if (ids.length === 0) return new Map();
    const members = await membersOf(tx, ids);
    const boxes = boxesOf(members.map((m) => ({ rmaNumber: m.returnOrder.rmaNumber, boxId: m.scBoxId })));
    return new Map(
        [...boxes].map(([id, box]) => [id, { box, members: members.filter((m) => m.scBoxId === id).map(toMember) }])
    );
}

/** Semua barang di box yang memuat barang-barang ini, termasuk barangnya sendiri. Kosong bila tidak ada yang satu box. */
export async function boxMembersWithinTx(tx: Tx, itemIds: string[]): Promise<MemberRow[]> {
    const items = await tx.returnItem.findMany({ where: { id: { in: itemIds } }, select: { scBoxId: true } });
    const ids = boxIdsOf(items);
    return ids.length > 0 ? await membersOf(tx, ids) : [];
}

const rmaNames = (rows: MemberRow[]) => [...new Set(rows.map((r) => r.returnOrder.rmaNumber))].sort().join(', ');

/** Tolak bila ada isi box yang tertinggal. `action` melengkapi "... bersama", misalnya "Serahkan". */
export async function assertWholeBoxes(tx: Tx, itemIds: string[], action: string): Promise<MemberRow[]> {
    const members = await boxMembersWithinTx(tx, itemIds);
    const included = new Set(itemIds);
    const left = members.find((m) => !included.has(m.id));
    if (!left) return members;
    const box = members.filter((m) => m.scBoxId === left.scBoxId);
    throw new Error(
        `${rmaNames(box.filter((m) => included.has(m.id)))} satu box dengan ${rmaNames(box.filter((m) => !included.has(m.id)))}. ${action} bersama.`
    );
}

/** Tolak bila instruksi untuk satu box tidak lengkap atau tidak sama. */
export async function assertBoxTickets(tx: Tx, itemIds: string[]) {
    const members = await boxMembersWithinTx(tx, itemIds);
    for (const id of boxIdsOf(members)) {
        const problem = boxTicketProblem(members.filter((m) => m.scBoxId === id).map(toMember));
        if (problem) throw new Error(problem);
    }
}

/** Lepas barang dari box-nya. Box yang tinggal berisi satu RMA tidak lagi ditandai. */
export async function leaveBoxWithinTx(tx: Tx, itemIds: string[]) {
    const items = await tx.returnItem.findMany({ where: { id: { in: itemIds }, scBoxId: { not: null } }, select: { scBoxId: true } });
    if (items.length === 0) return;
    await tx.returnItem.updateMany({ where: { id: { in: itemIds } }, data: { scBoxId: null } });
    for (const scBoxId of boxIdsOf(items)) {
        const rest = await tx.returnItem.findMany({ where: { scBoxId }, select: { returnOrderId: true } });
        if (new Set(rest.map((r) => r.returnOrderId)).size === 1) {
            await tx.returnItem.updateMany({ where: { scBoxId }, data: { scBoxId: null } });
        }
    }
}

/** Satukan barang menjadi satu box baru, lepas dari box sebelumnya. */
export async function createBoxWithinTx(tx: Tx, itemIds: string[]) {
    await leaveBoxWithinTx(tx, itemIds);
    await tx.returnItem.updateMany({ where: { id: { in: itemIds } }, data: { scBoxId: randomUUID() } });
}

const placedSelect = {
    id: true,
    scBoxId: true,
    returnOrderId: true,
    arrivalId: true,
    mergedIntoId: true,
    packingStatus: true,
    outboundReleasedAt: true,
    currentGrade: true,
    currentBin: { select: { code: true } },
    returnOrder: { select: { rmaNumber: true } },
    investigations: { where: { status: { not: 'RESOLVED' } }, select: { id: true } },
    instructions: {
        where: { type: 'RE_QC', status: { in: ACTIVE_INSTRUCTION_STATUSES }, sentToQcAt: { not: null } },
        select: { id: true },
    },
} satisfies Prisma.ReturnItemSelect;

const placeOf = (item: Prisma.ReturnItemGetPayload<{ select: typeof placedSelect }>) =>
    scPlace({
        packingStatus: item.packingStatus,
        released: item.outboundReleasedAt !== null,
        graded: item.currentGrade !== null,
        investigated: item.investigations.length > 0,
        atReQc: item.instructions.length > 0,
        binCode: item.currentBin?.code ?? null,
    });

/** Barang ini beserta barang lain dari kedatangan yang sama di tempat yang sama (data lama berisi beberapa SKU). */
async function loadPlaced(tx: Tx, id: string) {
    const item = await tx.returnItem.findUnique({ where: { id }, select: placedSelect });
    if (!item) throw new Error('Barang tidak ditemukan. Muat ulang halaman.');
    const { rmaNumber } = item.returnOrder;
    const place = placeOf(item);
    if (!place) throw new Error(`${rmaNumber} sudah tidak di Stock Control. Muat ulang halaman.`);
    const siblings = await tx.returnItem.findMany({
        where: { returnOrderId: item.returnOrderId, arrivalId: item.arrivalId, mergedIntoId: null },
        select: placedSelect,
    });
    return { ...item, rmaNumber, place, ids: siblings.filter((s) => placeOf(s) === place).map((s) => s.id) };
}

export class ScBoxService {
    /** SC membetulkan tanda satu box supaya sama dengan fisiknya. Barangnya sendiri tidak berpindah. */
    static async change(input: unknown, userId: string): Promise<{ rmaNumber: string; boxmates: string[] }> {
        const command = changeBoxSchema.parse(input);
        const targetId = command.action === 'JOIN' ? command.withItemId : null;

        return await prisma.$transaction(async (tx) => {
            const picked = [command.returnItemId, ...(targetId ? [targetId] : [])];
            const members = await boxMembersWithinTx(tx, picked);
            await lockOrdersOfItems(tx, [...picked, ...members.map((m) => m.id)]);

            const item = await loadPlaced(tx, command.returnItemId);
            const matesOf = async () =>
                (await boxMembersWithinTx(tx, [item.id])).map((m) => m.returnOrder.rmaNumber).filter((r) => r !== item.rmaNumber);
            const before = [...new Set(await matesOf())].sort();

            if (targetId) {
                const target = await loadPlaced(tx, targetId);
                if (target.returnOrderId === item.returnOrderId) throw new Error('Pilih RMA lain untuk disatukan.');
                if (target.place !== item.place) {
                    throw new Error(
                        `${item.rmaNumber} (${item.place}) dan ${target.rmaNumber} (${target.place}) tidak di tempat yang sama, jadi tidak bisa satu box.`
                    );
                }
                if (item.scBoxId === null || item.scBoxId !== target.scBoxId) {
                    const inBox = target.scBoxId
                        ? await tx.returnItem.count({ where: { scBoxId: target.scBoxId, returnOrderId: item.returnOrderId, id: { notIn: item.ids } } })
                        : 0;
                    if (inBox > 0) throw new Error(sameRmaInBoxProblem(item.rmaNumber));
                    await leaveBoxWithinTx(tx, item.ids);
                    // Box tujuan bisa ikut terlepas bila isinya tinggal satu RMA, jadi dibaca ulang.
                    const { scBoxId } = await tx.returnItem.findUniqueOrThrow({ where: { id: target.id }, select: { scBoxId: true } });
                    if (scBoxId) await tx.returnItem.updateMany({ where: { id: { in: item.ids } }, data: { scBoxId } });
                    else await createBoxWithinTx(tx, [...item.ids, ...target.ids]);
                }
            } else {
                await leaveBoxWithinTx(tx, item.ids);
            }

            const boxmates = [...new Set(await matesOf())].sort();
            await tx.auditLog.create({
                data: {
                    entityType: 'ReturnItem',
                    entityId: item.id,
                    action: 'SC_BOX_CHANGED',
                    previousState: { boxWith: before },
                    newState: { boxWith: boxmates },
                    performedById: userId,
                },
            });
            return { rmaNumber: item.rmaNumber, boxmates };
        });
    }
}
