import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';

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
}
