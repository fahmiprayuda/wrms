import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { classifyImport, parseMasterImport, type ImportOrder } from '@/lib/master-data-import';

/**
 * MasterDataService
 * Adapter/Repository untuk mengakses Master Data RMA eksternal (OMS / ERP Blibli).
 * Saat ini membaca dari tabel dummy `master_rma_orders` & `master_rma_items`.
 * Saat integrasi ke API Master Data produksi nanti, cukup ubah implementasi di file ini.
 */
export class MasterDataService {
  static async lookupByCode(
    code: string,
    db: Prisma.TransactionClient | typeof prisma = prisma
  ) {
    const clean = code.trim();
    if (!clean) return null;

    const master = await db.masterRmaOrder.findFirst({
      where: {
        OR: [
          { rmaNumber: { equals: clean, mode: 'insensitive' } },
          { trackingNumber: { equals: clean, mode: 'insensitive' } },
        ],
      },
      include: {
        items: true,
      },
    });

    if (!master) return null;

    return {
      id: master.id,
      source: 'MASTER_DATA' as const,
      rmaNumber: master.rmaNumber,
      orderItemId: master.orderItemId,
      trackingNumber: master.trackingNumber,
      courierName: master.courierName,
      senderName: master.senderName,
      senderContact: master.senderContact,
      tradeType: master.tradeType,
      koliCount: master.expectedKoli,
      notes: master.returnReason,
      warehouseCode: master.warehouseCode,
      returnItems: master.items.map((it) => ({
        id: it.id,
        sku: it.sku,
        productName: it.productName,
        quantity: it.quantity,
        tradeType: it.tradeType,
        ownershipType: it.ownershipType,
        merchantName: it.merchantName,
      })),
    };
  }

  /**
   * Import data retur dari file (Issue #53). `commit: false` hanya menghitung preview.
   * Data operasional gudang tidak disentuh.
   */
  static async importRows(data: unknown[][], options: { commit: boolean; fileName: string; userId: string }) {
    const parsed = parseMasterImport(data);

    const run = async (db: Prisma.TransactionClient) => {
      const existing = await db.masterRmaOrder.findMany({
        where: {
          OR: [
            { rmaNumber: { in: parsed.orders.map((o) => o.rmaNumber) } },
            { trackingNumber: { in: parsed.orders.map((o) => o.trackingNumber) } },
          ],
        },
        include: { items: true },
      });
      const result = classifyImport(parsed.orders, existing);
      const rejected = [...parsed.rejected, ...result.rejected].sort((a, b) => a.row - b.row);
      const summary = {
        created: result.created.length,
        updated: result.updated.length,
        unchanged: result.unchanged.length,
        rejected: new Set(rejected.map((r) => r.rmaNumber || `baris-${r.row}`)).size,
      };

      if (options.commit && summary.created + summary.updated > 0) {
        const idByRma = new Map(existing.map((o) => [o.rmaNumber, o.id]));
        const header = (o: ImportOrder) => ({
          rmaNumber: o.rmaNumber,
          orderItemId: o.orderItemId,
          trackingNumber: o.trackingNumber,
          courierName: o.courierName,
          senderName: o.senderName,
          senderContact: o.senderContact,
          tradeType: o.tradeType,
          expectedKoli: o.expectedKoli,
          returnReason: o.returnReason,
        });

        const fresh = result.created.map((order) => ({ id: randomUUID(), order }));
        await db.masterRmaOrder.createMany({ data: fresh.map(({ id, order }) => ({ id, ...header(order) })) });
        for (const order of result.updated) {
          await db.masterRmaOrder.update({ where: { id: idByRma.get(order.rmaNumber)! }, data: header(order) });
        }
        await db.masterRmaItem.deleteMany({
          where: { masterOrderId: { in: result.updated.map((o) => idByRma.get(o.rmaNumber)!) } },
        });
        await db.masterRmaItem.createMany({
          data: [
            ...fresh,
            ...result.updated.map((order) => ({ id: idByRma.get(order.rmaNumber)!, order })),
          ].flatMap(({ id, order }) => order.items.map((item) => ({ masterOrderId: id, ...item }))),
        });
        await db.auditLog.create({
          data: {
            entityType: 'MasterData',
            entityId: randomUUID(),
            action: 'MASTER_DATA_IMPORTED',
            newState: { fileName: options.fileName, ...summary },
            performedById: options.userId,
          },
        });
      }
      return { summary, rejected };
    };

    if (!options.commit) return await run(prisma);
    try {
      return await prisma.$transaction(run, { timeout: 120_000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new Error('Master Data berubah saat import berjalan. Ulangi preview lalu import.');
      }
      throw error;
    }
  }
}
