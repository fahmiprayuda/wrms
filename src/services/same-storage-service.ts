/** Jenis storage yang sudah dipakai barang-barang satu RMA (Issue #139). Hanya membaca. */
import type { Prisma } from '@prisma/client';
import { sameStorageClaim, sameStorageProblem, storageClaims, type StorageClaim } from '@/lib/same-storage';
import { positionInclude, positionOf, type PositionedItem } from '@/services/inventory-service';

type Tx = Prisma.TransactionClient;

export const claimsOf = (items: PositionedItem[], binTypeByCategory: Map<string, string | null>): StorageClaim[] =>
    items.flatMap((item) => {
        const position = positionOf(item);
        const relocation = item.instructions.find((t) => t.type === 'RELOCATION');
        return storageClaims({
            ...item,
            plannedBinType: binTypeByCategory.get(item.inspectionRecords[0]?.qcCategoryCode ?? '') ?? null,
            atReQc: item.instructions.some((t) => t.type === 'RE_QC' && t.sentToQcAt !== null),
            lost: position.stage === 'LOST',
            relocation: relocation?.destinationBin
                ? { binType: relocation.destinationBin.binType, ticketNumber: relocation.ticketNumber }
                : null,
            position: position.label,
        });
    });

/** Jenis storage per kategori hasil QC. Kategori nonaktif tetap dibaca karena barang lama masih memakainya. */
export async function loadCategoryBinTypes(db: Tx): Promise<Map<string, string | null>> {
    const categories = await db.qcConfigOption.findMany({ where: { optionType: 'CATEGORY' }, select: { code: true, defaultBinType: true } });
    return new Map(categories.map((c) => [c.code, c.defaultBinType]));
}

/** Storage yang dipakai semua barang RMA-RMA ini, per ID RMA. */
export async function loadStorageClaims(db: Tx, orderIds: string[]): Promise<Map<string, StorageClaim[]>> {
    const [items, binTypes] = await Promise.all([
        db.returnItem.findMany({ where: { returnOrderId: { in: orderIds } }, include: positionInclude }),
        loadCategoryBinTypes(db),
    ]);
    const byOrder = new Map<string, PositionedItem[]>();
    for (const item of items) byOrder.set(item.returnOrderId, [...(byOrder.get(item.returnOrderId) ?? []), item]);
    return new Map([...byOrder].map(([id, list]) => [id, claimsOf(list, binTypes)]));
}

/** Tolak bila barang lain dari RMA yang sama sudah ada, atau akan disimpan, di jenis storage ini. */
export async function assertStorageFree(
    tx: Tx,
    item: { id: string; returnOrderId: string; arrivalId: string | null; rmaNumber: string },
    binType: string
) {
    const claims = (await loadStorageClaims(tx, [item.returnOrderId])).get(item.returnOrderId) ?? [];
    const claim = sameStorageClaim(claims, binType, { itemIds: [item.id], arrivalId: item.arrivalId });
    if (claim) throw new Error(sameStorageProblem(item.rmaNumber, claim));
}
