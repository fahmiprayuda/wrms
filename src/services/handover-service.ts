import { prisma } from '@/lib/prisma';
import { z } from 'zod';

export const scannedItemSchema = z.object({
  rmaNumber: z.string().min(1, 'Kode RMA wajib diisi.').trim(),
  trackingNumber: z.string().min(1, 'Nomor resi (AWB) wajib diisi.').trim(),
  koliCount: z.number().int().min(1, 'Koli minimal 1.').default(1),
});

export const createHandoverSchema = z.object({
  logisticsPartner: z.string().min(1, 'Nama logistik/ekspedisi wajib diisi.').trim(),
  driverName: z.string().min(1, 'Nama kurir / driver wajib diisi.').trim(),
  driverPhone: z.string().optional().default(''),
  vehiclePlate: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  scannedItems: z.array(scannedItemSchema).min(1, 'Minimal 1 paket yang diserahterimakan.'),
});

export type CreateHandoverInput = z.infer<typeof createHandoverSchema>;

export class HandoverService {
  /**
   * Cari data paket retur di database master berdasarkan RMA atau No. Resi (AWB)
   */
  static async lookupCode(code: string) {
    const clean = code.trim();
    if (!clean) return null;

    const order = await prisma.returnOrder.findFirst({
      where: {
        OR: [
          { rmaNumber: { equals: clean, mode: 'insensitive' } },
          { trackingNumber: { equals: clean, mode: 'insensitive' } },
        ],
      },
      include: {
        returnItems: true,
        handoverManifest: true,
      },
    });

    return order;
  }

  /**
   * Selesaikan Sesi Serah Terima Kurir & Buat Bukti Handover Manifest
   */
  static async createManifest(input: CreateHandoverInput, receivedById: string) {
    const validated = createHandoverSchema.parse(input);

    return await prisma.$transaction(async (tx) => {
      // 1. Generate Manifest Number: MNF-YYYYMMDD-XXXX
      const today = new Date();
      const dateStr = today.toISOString().slice(0, 10).replace(/-/g, '');
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const countToday = await tx.handoverManifest.count({
        where: { createdAt: { gte: todayStart } },
      });
      const manifestNumber = `MNF-${dateStr}-${String(countToday + 1).padStart(4, '0')}`;

      // 2. Hitung total koli dan total paket
      const totalKoli = validated.scannedItems.reduce((acc, it) => acc + it.koliCount, 0);
      const totalPackages = validated.scannedItems.length;

      // 3. Buat HandoverManifest record
      const manifest = await tx.handoverManifest.create({
        data: {
          manifestNumber,
          logisticsPartner: validated.logisticsPartner,
          driverName: validated.driverName,
          driverPhone: validated.driverPhone || '',
          vehiclePlate: validated.vehiclePlate || '',
          totalKoli,
          totalPackages,
          notes: validated.notes || '',
          receivedById,
        },
      });

      // 4. Update data ReturnOrder yang cocok
      const updatedOrderIds: string[] = [];
      for (const item of validated.scannedItems) {
        const existing = await tx.returnOrder.findFirst({
          where: {
            OR: [
              { rmaNumber: { equals: item.rmaNumber, mode: 'insensitive' } },
              { trackingNumber: { equals: item.trackingNumber, mode: 'insensitive' } },
            ],
          },
        });

        if (existing) {
          await tx.returnOrder.update({
            where: { id: existing.id },
            data: {
              handoverManifestId: manifest.id,
              isHandoverComplete: true,
              handoverAt: new Date(),
              koliCount: item.koliCount,
              trackingNumber: item.trackingNumber || existing.trackingNumber,
              courierName: validated.logisticsPartner || existing.courierName,
            },
          });
          updatedOrderIds.push(existing.id);
        } else {
          // Jika RMA belum ada di master DB, buat record ReturnOrder baru agar tetap tercatat di manifest & daftar paket diterima
          const created = await tx.returnOrder.create({
            data: {
              rmaNumber: item.rmaNumber,
              trackingNumber: item.trackingNumber,
              courierName: validated.logisticsPartner,
              senderName: 'Customer Retur',
              senderContact: '',
              koliCount: item.koliCount,
              status: 'RECEIVED',
              isHandoverComplete: true,
              handoverAt: new Date(),
              handoverManifestId: manifest.id,
              receivedById,
            },
          });
          updatedOrderIds.push(created.id);
        }
      }

      // 5. Catat audit log
      await tx.auditLog.create({
        data: {
          entityType: 'HandoverManifest',
          entityId: manifest.id,
          action: 'HANDOVER_MANIFEST_CREATED',
          newState: {
            manifestNumber,
            logistics: validated.logisticsPartner,
            driver: validated.driverName,
            totalKoli,
            totalPackages,
            matchedOrdersCount: updatedOrderIds.length,
          },
          performedById: receivedById,
        },
      });

      // 6. Return manifest lengkap dengan data ReturnOrder
      return await tx.handoverManifest.findUnique({
        where: { id: manifest.id },
        include: {
          returnOrders: {
            include: {
              returnItems: true,
            },
          },
          receivedBy: {
            select: { name: true, email: true },
          },
        },
      });
    });
  }
}
