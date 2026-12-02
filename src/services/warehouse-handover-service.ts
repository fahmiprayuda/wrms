import { prisma } from '@/lib/prisma';
import { RmaStatus } from '@/types/domain';
import { z } from 'zod';

export const scHandoverItemSchema = z.object({
  shipmentId: z.string().optional().nullable(),
  orderId: z.string().min(1, 'ID Order wajib diisi.'),
  weightKg: z.number().positive('Berat produk (kg) harus lebih dari 0.'),
});

export const createScHandoverSchema = z.object({
  receivedByScId: z.string().min(1, 'Petugas Stock Control wajib dipilih.'),
  notes: z.string().optional().default(''),
  items: z.array(scHandoverItemSchema).min(1, 'Minimal 1 barang yang diserahkan ke Stock Control.'),
});

export type CreateScHandoverInput = z.infer<typeof createScHandoverSchema>;

export class WarehouseHandoverService {
  /**
   * Ambil daftar user aktif untuk dropdown Petugas Stock Control penerima
   */
  static async getWarehouseStaff() {
    return await prisma.user.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
    });
  }

  /**
   * Ambil daftar barang yang sudah selesai di-QC (GRADED) dan siap diserahkan ke Stock Control
   */
  static async getReadyForScHandover() {
    const orders = await prisma.returnOrder.findMany({
      where: {
        status: {
          in: [RmaStatus.GRADED, RmaStatus.DISPOSITION_PENDING, RmaStatus.SETTLED],
        },
        OR: [
          {
            shipments: {
              some: {
                warehouseHandoverAt: null,
                inspectionRecords: { some: {} },
              },
            },
          },
          {
            shipments: { none: {} },
            warehouseHandoverAt: null,
            returnItems: { some: { inspectionRecords: { some: {} } } },
          },
        ],
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        returnItems: {
          include: {
            inspectionRecords: {
              orderBy: { inspectedAt: 'desc' },
              include: {
                inspector: { select: { name: true } },
              },
            },
          },
        },
        shipments: {
          orderBy: { shipmentSeq: 'asc' },
          include: {
            inspectionRecords: {
              orderBy: { inspectedAt: 'desc' },
              include: {
                inspector: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    return orders;
  }

  /**
   * Ambil daftar manifest serah terima QC -> Stock Control (SC-MNF-...)
   */
  static async getWarehouseManifests() {
    return await prisma.warehouseHandoverManifest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        handedOverBy: { select: { id: true, name: true, email: true } },
        receivedBySc: { select: { id: true, name: true, email: true } },
        returnShipments: {
          orderBy: { shipmentSeq: 'asc' },
          include: {
            warehouseReceivedBy: { select: { id: true, name: true } },
            returnOrder: {
              include: {
                returnItems: {
                  include: {
                    currentBin: true,
                    inspectionRecords: {
                      orderBy: { inspectedAt: 'desc' },
                      take: 1,
                    },
                  },
                },
              },
            },
            inspectionRecords: {
              orderBy: { inspectedAt: 'desc' },
              take: 1,
            },
          },
        },
        returnOrders: {
          where: { shipments: { none: {} } },
          include: {
            warehouseReceivedBy: { select: { id: true, name: true } },
            returnItems: {
              include: {
                currentBin: true,
                inspectionRecords: {
                  orderBy: { inspectedAt: 'desc' },
                  take: 1,
                },
              },
            },
          },
        },
      },
    });
  }

  /**
   * Buat Manifest Serah Terima QC -> Stock Control beserta berat aktual (kg) per barang
   */
  static async createScHandoverManifest(
    input: CreateScHandoverInput,
    handedOverById: string
  ) {
    const validated = createScHandoverSchema.parse(input);
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      const scUser = await tx.user.findUnique({
        where: { id: validated.receivedByScId },
        select: { id: true, name: true },
      });

      if (!scUser) {
        throw new Error('Petugas Stock Control tidak ditemukan.');
      }

      const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
      const todayStart = new Date(now);
      todayStart.setHours(0, 0, 0, 0);

      const countToday = await tx.warehouseHandoverManifest.count({
        where: { createdAt: { gte: todayStart } },
      });
      const manifestNumber = `SC-MNF-${dateStr}-${String(countToday + 1).padStart(4, '0')}`;

      const totalWeightKg = Number(
        validated.items.reduce((acc, it) => acc + it.weightKg, 0).toFixed(3)
      );

      const manifest = await tx.warehouseHandoverManifest.create({
        data: {
          manifestNumber,
          totalPackages: validated.items.length,
          totalWeightKg,
          notes: validated.notes?.trim() || null,
          handedOverById,
          receivedByScId: scUser.id,
          receivedByScName: scUser.name,
        },
      });

      for (const item of validated.items) {
        if (item.shipmentId) {
          const sh = await tx.returnShipment.findUnique({
            where: { id: item.shipmentId },
            include: { returnOrder: true },
          });
          if (!sh) {
            throw new Error(`Data kedatangan paket (${item.shipmentId}) tidak ditemukan.`);
          }
          if (sh.warehouseHandoverAt) {
            throw new Error(
              `Paket ${sh.returnOrder.rmaNumber} (#${sh.shipmentSeq}) sudah pernah diserahkan ke Stock Control.`
            );
          }

          await tx.returnShipment.update({
            where: { id: sh.id },
            data: {
              weightKg: item.weightKg,
              warehouseHandoverAt: now,
              warehouseHandoverById: handedOverById,
              warehouseHandoverManifestId: manifest.id,
            },
          });

          await tx.returnOrder.update({
            where: { id: sh.returnOrderId },
            data: {
              weightKg: item.weightKg,
              warehouseHandoverAt: now,
              warehouseHandoverById: handedOverById,
              warehouseHandoverManifestId: manifest.id,
            },
          });

          await tx.auditLog.create({
            data: {
              entityType: 'ReturnOrder',
              entityId: sh.returnOrderId,
              action: 'HANDOVER_TO_STOCK_CONTROL',
              newState: {
                manifestNumber,
                shipmentId: sh.id,
                shipmentSeq: sh.shipmentSeq,
                weightKg: item.weightKg,
                receivedByScName: scUser.name,
              },
              performedById: handedOverById,
            },
          });
        } else {
          const ord = await tx.returnOrder.findUnique({
            where: { id: item.orderId },
          });
          if (!ord) {
            throw new Error(`RMA (${item.orderId}) tidak ditemukan.`);
          }
          const unhandedShipmentCount = await tx.returnShipment.count({
            where: { returnOrderId: ord.id, warehouseHandoverAt: null },
          });
          if (ord.warehouseHandoverAt && unhandedShipmentCount === 0) {
            throw new Error(
              `RMA ${ord.rmaNumber} sudah pernah diserahkan ke Stock Control.`
            );
          }

          await tx.returnOrder.update({
            where: { id: ord.id },
            data: {
              weightKg: item.weightKg,
              warehouseHandoverAt: now,
              warehouseHandoverById: handedOverById,
              warehouseHandoverManifestId: manifest.id,
            },
          });

          if (unhandedShipmentCount > 0) {
            await tx.returnShipment.updateMany({
              where: {
                returnOrderId: ord.id,
                warehouseHandoverAt: null,
              },
              data: {
                weightKg: item.weightKg,
                warehouseHandoverAt: now,
                warehouseHandoverById: handedOverById,
                warehouseHandoverManifestId: manifest.id,
              },
            });
          }

          await tx.auditLog.create({
            data: {
              entityType: 'ReturnOrder',
              entityId: ord.id,
              action: 'HANDOVER_TO_STOCK_CONTROL',
              newState: {
                manifestNumber,
                weightKg: item.weightKg,
                receivedByScName: scUser.name,
              },
              performedById: handedOverById,
            },
          });
        }
      }

      return await tx.warehouseHandoverManifest.findUnique({
        where: { id: manifest.id },
        include: {
          handedOverBy: { select: { name: true } },
          receivedBySc: { select: { name: true } },
          returnShipments: {
            include: {
              returnOrder: { include: { returnItems: true } },
            },
          },
          returnOrders: {
            where: { shipments: { none: {} } },
            include: { returnItems: true },
          },
        },
      });
    });
  }

  /**
   * Stock Control konfirmasi terima manifest / item dari QC sebelum putaway ke Storage
   */
  static async confirmScReceipt(manifestId: string, scUserId: string) {
    if (!manifestId) {
      throw new Error('ID Manifest wajib diisi.');
    }

    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      const manifest = await tx.warehouseHandoverManifest.findUnique({
        where: { id: manifestId },
        include: {
          returnShipments: true,
          returnOrders: { where: { shipments: { none: {} } } },
        },
      });

      if (!manifest) {
        throw new Error('Manifest serah terima QC → Stock Control tidak ditemukan.');
      }

      await tx.warehouseHandoverManifest.update({
        where: { id: manifest.id },
        data: { scConfirmedAt: now },
      });

      for (const sh of manifest.returnShipments) {
        if (!sh.warehouseReceivedAt) {
          await tx.returnShipment.update({
            where: { id: sh.id },
            data: {
              warehouseReceivedAt: now,
              warehouseReceivedById: scUserId,
            },
          });

          await tx.returnOrder.update({
            where: { id: sh.returnOrderId },
            data: {
              warehouseReceivedAt: now,
              warehouseReceivedById: scUserId,
            },
          });
        }
      }

      for (const ord of manifest.returnOrders) {
        if (!ord.warehouseReceivedAt) {
          await tx.returnOrder.update({
            where: { id: ord.id },
            data: {
              warehouseReceivedAt: now,
              warehouseReceivedById: scUserId,
            },
          });
        }
      }

      return { manifestId: manifest.id, confirmedAt: now.toISOString() };
    });
  }
}
