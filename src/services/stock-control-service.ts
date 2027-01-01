/** Riwayat barang di Stock Control, satu baris per periode (Issue #121). */
import type { BinType, Prisma } from '@prisma/client';
import { originLabel, originSelect } from '@/lib/package-content';
import { picProblem, type PicOption } from '@/lib/pic';
import { WAREHOUSE_RECEIVER_ROLES } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import type { ScBox } from '@/lib/sc-box';
import { loadBoxes } from '@/services/sc-box-service';
import { stayNote, stayStorage, STAY_VIEWS, type StayExit, type StayFilter, type StayView } from '@/lib/stock-control';
import type { QtyWithPcs } from '@/lib/units';

type Tx = Prisma.TransactionClient;
type StayItem = QtyWithPcs & { id: string };
interface StayEvent {
    picId: string;
    at: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const RECAP_PAGE_SIZE = 50;

/** PIC yang dicatat: pilihan petugas, atau akun yang login. `giverIds` adalah yang menyerahkan barangnya ke SC. */
export async function resolvePicWithinTx(tx: Tx, picId: string | undefined, userId: string, giverIds: string[] = []): Promise<string> {
    if (!picId || picId === userId) return userId;
    const pic = await tx.user.findUnique({ where: { id: picId }, select: { isActive: true, role: true } });
    const problem = picProblem(pic, giverIds.includes(picId));
    if (problem) throw new Error(problem);
    return picId;
}

const qtyOf = ({ quantity, pcsPerQty, physicalPcs }: StayItem) => ({ quantity, pcsPerQty, physicalPcs });

/** Barang diterima SC. Data lama: paket susulan untuk barang yang masih di SC hanya memperbarui qty periodenya. */
export async function enterStockControlWithinTx(tx: Tx, items: StayItem[], { picId, at }: StayEvent) {
    for (const item of items) {
        await tx.stockControlStay.upsert({
            where: { activeKey: item.id },
            update: qtyOf(item),
            create: { ...qtyOf(item), returnItemId: item.id, activeKey: item.id, enteredAt: at, picInId: picId },
        });
    }
}

/** Barang selesai putaway. */
export async function recordStayStorageWithinTx(tx: Tx, returnItemId: string, bin: { code: string; binType: BinType }) {
    await tx.stockControlStay.updateMany({
        where: { activeKey: returnItemId },
        data: { binCode: bin.code, binType: bin.binType },
    });
}

/** Barang keluar dari SC. Tidak berpengaruh bila barangnya memang sudah keluar. */
export async function leaveStockControlWithinTx(
    tx: Tx,
    returnItemId: string,
    { reason, detail = null, picId, at }: StayEvent & { reason: StayExit; detail?: string | null }
) {
    await tx.stockControlStay.updateMany({
        where: { activeKey: returnItemId },
        data: { activeKey: null, exitedAt: at, picOutId: picId, exitReason: reason, exitDetail: detail },
    });
}

/** Pindah storage: periode lama ditutup dan periode baru dibuka oleh petugas yang sama. */
export async function relocateStayWithinTx(tx: Tx, item: StayItem, bin: { code: string; binType: BinType }, event: StayEvent) {
    await leaveStockControlWithinTx(tx, item.id, { ...event, reason: 'RELOCATION', detail: bin.code });
    await enterStockControlWithinTx(tx, [item], event);
    await recordStayStorageWithinTx(tx, item.id, bin);
}

/** Tanggal filter berlaku untuk tanggal keluar di Out, dan tanggal masuk di Available dan All. */
export function stayWhere({ view, q, from, to }: StayFilter): Prisma.StockControlStayWhereInput {
    const contains = { contains: q, mode: 'insensitive' as const };
    const time = {
        ...(from ? { gte: new Date(`${from}T00:00:00+07:00`) } : {}),
        ...(to ? { lt: new Date(Date.parse(`${to}T00:00:00+07:00`) + DAY_MS) } : {}),
    };
    const dated = Boolean(from || to);
    return {
        ...(view === 'OUT' ? { exitedAt: dated ? time : { not: null } } : dated ? { enteredAt: time } : {}),
        ...(view === 'AVAILABLE' ? { exitedAt: null } : {}),
        ...(q
            ? {
                  returnItem: {
                      OR: [
                          { sku: contains },
                          { productName: contains },
                          { returnOrder: { rmaNumber: contains } },
                          { returnOrder: { orderItemId: contains } },
                      ],
                  },
              }
            : {}),
    };
}

const recapInclude = {
    returnItem: { select: { sku: true, productName: true, scBoxId: true, ...originSelect, returnOrder: { select: { rmaNumber: true, orderItemId: true } } } },
    picIn: { select: { name: true } },
    picOut: { select: { name: true } },
} satisfies Prisma.StockControlStayInclude;

const toRow = (stay: Prisma.StockControlStayGetPayload<{ include: typeof recapInclude }>, box: ScBox | null) => ({
    id: stay.id,
    rmaNumber: stay.returnItem.returnOrder.rmaNumber,
    /** Keterangan untuk barang dari paket susulan (Issue #139). */
    origin: originLabel(stay.returnItem),
    orderItemId: stay.returnItem.returnOrder.orderItemId,
    sku: stay.returnItem.sku,
    productName: stay.returnItem.productName,
    quantity: stay.quantity,
    pcsPerQty: stay.pcsPerQty,
    physicalPcs: stay.physicalPcs,
    storage: stayStorage(stay),
    enteredAt: stay.enteredAt,
    picIn: stay.picIn?.name ?? '',
    exitedAt: stay.exitedAt,
    picOut: stay.picOut?.name ?? '',
    note: stayNote(stay),
    /** Tanda satu box yang berlaku sekarang, jadi hanya untuk barang yang masih di SC (Issue #123). */
    box: stay.exitedAt ? null : box,
});
export type RecapRow = ReturnType<typeof toRow>;

export class StockControlService {
    /** Pilihan PIC: Operator dan Warehouse Lead aktif, ditambah akun yang login. */
    static async getPicOptions(userId: string | null): Promise<PicOption[]> {
        return await prisma.user.findMany({
            where: { OR: [{ isActive: true, role: { in: WAREHOUSE_RECEIVER_ROLES } }, ...(userId ? [{ id: userId }] : [])] },
            orderBy: { name: 'asc' },
            select: { id: true, name: true },
        });
    }

    /** Baris rekap, yang terbaru di atas. Tanpa `page` berarti semuanya, untuk export. */
    static async getRows(filter: StayFilter, page?: number): Promise<RecapRow[]> {
        const stays = await prisma.stockControlStay.findMany({
            where: stayWhere(filter),
            orderBy: [filter.view === 'OUT' ? { exitedAt: 'desc' } : { enteredAt: 'desc' }, { id: 'desc' }],
            include: recapInclude,
            ...(page ? { skip: (page - 1) * RECAP_PAGE_SIZE, take: RECAP_PAGE_SIZE } : {}),
        });
        const boxes = await loadBoxes(stays.map((s) => s.returnItem));
        return stays.map((stay) => toRow(stay, boxes.get(stay.returnItem.scBoxId ?? '')?.box ?? null));
    }

    static async getRecap(filter: StayFilter, requestedPage: number) {
        const totals = await Promise.all(STAY_VIEWS.map((view) => prisma.stockControlStay.count({ where: stayWhere({ ...filter, view }) })));
        const counts = Object.fromEntries(STAY_VIEWS.map((view, i) => [view, totals[i]])) as Record<StayView, number>;
        const pageCount = Math.max(1, Math.ceil(counts[filter.view] / RECAP_PAGE_SIZE));
        const page = Math.min(Math.max(1, Math.trunc(requestedPage) || 1), pageCount);
        return { rows: await this.getRows(filter, page), counts, page, pageCount };
    }
}
export type Recap = Awaited<ReturnType<typeof StockControlService.getRecap>>;
