import { lockSequence } from '@/lib/sequence-lock';
import { startOfWibDay, wibDateStamp } from '@/lib/wib';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { RmaStatus } from '@/types/domain';
import { z } from 'zod';
import { createDispositionSchema } from '@/lib/validators/schemas';
import { totalUnits } from '@/lib/units';
import { executeDispositionWithinTx } from '@/services/disposition-execution-service';
import { WEIGHT_DISCREPANCY_ABSOLUTE_KG, WEIGHT_DISCREPANCY_PERCENT } from '@/constants/rma';

/**
 * Barang ship-out (packingStatus != NOT_APPLICABLE) diputuskan di QC dan jalurnya QC -> Packer.
 * Barang tersebut TIDAK ikut serah terima QC -> SC, tidak dihitung di validasi SC, dan tidak
 * menerima disposisi di SC. Helper ini mengambil hanya barang yang memang jalurnya lewat SC.
 */
async function getScRouteItems(
  tx: Prisma.TransactionClient,
  orderId: string
) {
  return await tx.returnItem.findMany({
    where: { returnOrderId: orderId, packingStatus: 'NOT_APPLICABLE' },
    select: { id: true, quantity: true },
  });
}

/**
 * Pastikan semua barang di `inputItems` milik order tsb dan memang jalurnya lewat SC
 * (bukan ship-out). Kalau `requireAll`, semua barang jalur-SC order itu juga wajib ada.
 */
function assertScItemsValid(
  rmaNumber: string,
  scItems: Array<{ id: string }>,
  inputItems: Array<{ returnItemId: string }>,
  requireAll: boolean
) {
  const allowed = new Set(scItems.map((i) => i.id));
  const seen = new Set<string>();

  for (const it of inputItems) {
    if (!allowed.has(it.returnItemId)) {
      throw new Error(
        `Barang (${it.returnItemId}) bukan bagian dari RMA ${rmaNumber} atau sudah diputuskan ship-out di QC. ` +
        'Barang ship-out diproses lewat jalur QC → Packer, bukan Stock Control.'
      );
    }
    if (seen.has(it.returnItemId)) {
      throw new Error(`Barang (${it.returnItemId}) terduplikasi pada RMA ${rmaNumber}.`);
    }
    seen.add(it.returnItemId);
  }

  if (requireAll && seen.size !== allowed.size) {
    throw new Error(
      `RMA ${rmaNumber}: ${allowed.size - seen.size} barang jalur Stock Control belum diberi keputusan disposisi.`
    );
  }
}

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

/**
 * Validasi fisik QC -> SC terintegrasi dengan putaway (Issue #21, ADR-006/007/008).
 */
export const scValidationEntrySchema = z.object({
  orderId: z.string().min(1, 'ID Order wajib diisi.'),
  shipmentId: z.string().optional().nullable(),
  actualWeightKg: z.number().positive('Berat aktual harus lebih dari 0.'),
  actualQty: z.number().int().nonnegative('Jumlah aktual tidak boleh negatif.'),
  items: z
    .array(createDispositionSchema)
    .min(1, 'Minimal 1 barang dengan keputusan disposisi (actionType + destinationBinId).'),
});

export const recordScValidationSchema = z.object({
  manifestId: z.string().min(1, 'ID Manifest wajib diisi.'),
  entries: z.array(scValidationEntrySchema).min(1, 'Minimal 1 entry validasi.'),
});
export type RecordScValidationInput = z.infer<typeof recordScValidationSchema>;

export const resolveScDiscrepancySchema = scValidationEntrySchema.extend({
  discrepancyResolutionNote: z.string().min(1, 'Catatan resolusi wajib diisi.'),
});
export type ResolveScDiscrepancyInput = z.infer<typeof resolveScDiscrepancySchema>;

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
        // Order yang SEMUA item-nya ship-out (packingStatus != NOT_APPLICABLE, diputuskan di QC)
        // jalurnya QC -> Packer, jadi tidak muncul di sini. Order campuran tetap muncul, tetapi
        // hanya barang jalur-SC yang dihitung/divalidasi (lihat getScRouteItems).
        returnItems: { some: { packingStatus: 'NOT_APPLICABLE' } },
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

      const dateStr = wibDateStamp(now);
      const todayStart = startOfWibDay(now);

      await lockSequence(tx, 'SC-MNF');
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
          if ((await getScRouteItems(tx, sh.returnOrderId)).length === 0) {
            throw new Error(
              `Semua barang RMA ${sh.returnOrder.rmaNumber} adalah ship-out. Jalurnya QC → Packer, bukan Stock Control.`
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
          if ((await getScRouteItems(tx, ord.id)).length === 0) {
            throw new Error(
              `Semua barang RMA ${ord.rmaNumber} adalah ship-out. Jalurnya QC → Packer, bukan Stock Control.`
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
   * Stock Control memvalidasi fisik (qty + berat) barang dari manifest QC, DAN
   * jika cocok langsung melakukan putaway (assign bin) dalam SATU aksi/transaksi
   * (Issue #21, ADR-006/007). Menggantikan confirmScReceipt yang lama.
   *
   * Item yang datanya cocok (MATCHED) -> langsung di-putaway lewat executeDispositionWithinTx.
   * Item yang datanya TIDAK cocok (DISCREPANCY) -> ditahan, TIDAK di-putaway,
   * warehouseReceivedAt TIDAK diisi (barang dianggap belum resmi diterima).
   */
  static async recordScValidationAndPutaway(input: RecordScValidationInput, scUserId: string) {
    const validated = recordScValidationSchema.parse(input);
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      const manifest = await tx.warehouseHandoverManifest.findUnique({
        where: { id: validated.manifestId },
      });

      if (!manifest) {
        throw new Error('Manifest serah terima QC → Stock Control tidak ditemukan.');
      }

      const results: Array<{ orderId: string; outcome: 'MATCHED' | 'DISCREPANCY'; discrepancyNotes?: string }> = [];

      for (const entry of validated.entries) {
        const shipment = entry.shipmentId
          ? await tx.returnShipment.findUnique({ where: { id: entry.shipmentId } })
          : null;
        const order = await tx.returnOrder.findUnique({ where: { id: entry.orderId } });

        if (!order) {
          throw new Error(`RMA (${entry.orderId}) tidak ditemukan.`);
        }

        const declaredWeightKg = entry.shipmentId ? shipment?.weightKg : order.weightKg;
        if (declaredWeightKg == null) {
          throw new Error(
            `Data berat deklarasi QC untuk RMA ${order.rmaNumber} belum ada. Pastikan manifest QC->SC sudah benar.`
          );
        }

        // Hanya barang jalur-SC (bukan ship-out) yang dihitung & divalidasi di SC.
        const scItems = await getScRouteItems(tx, entry.orderId);
        const expectedQty = totalUnits(scItems);
        const weightDelta = Math.abs(entry.actualWeightKg - declaredWeightKg);
        const tolerance = Math.max(
          WEIGHT_DISCREPANCY_ABSOLUTE_KG,
          declaredWeightKg * WEIGHT_DISCREPANCY_PERCENT
        );
        const isMatch = entry.actualQty === expectedQty && weightDelta <= tolerance;

        if (isMatch) {
          const matchedData = {
            scValidationStatus: 'MATCHED' as const,
            scActualWeightKg: entry.actualWeightKg,
            scActualQty: entry.actualQty,
            scValidatedAt: now,
            scValidatedById: scUserId,
            warehouseReceivedAt: now,
            warehouseReceivedById: scUserId,
          };

          if (shipment) {
            await tx.returnShipment.update({ where: { id: shipment.id }, data: matchedData });
          }
          await tx.returnOrder.update({ where: { id: order.id }, data: matchedData });

          assertScItemsValid(order.rmaNumber, scItems, entry.items, true);
          for (const itemInput of entry.items) {
            const validatedItem = createDispositionSchema.parse(itemInput);
            await executeDispositionWithinTx(tx, validatedItem, scUserId);
          }

          await tx.auditLog.create({
            data: {
              entityType: 'ReturnOrder',
              entityId: order.id,
              action: 'SC_VALIDATION_MATCHED',
              newState: { actualWeightKg: entry.actualWeightKg, actualQty: entry.actualQty },
              performedById: scUserId,
            },
          });

          results.push({ orderId: order.id, outcome: 'MATCHED' });
        } else {
          const discrepancyNotes =
            `Qty: expected ${expectedQty}, actual ${entry.actualQty}. ` +
            `Berat: deklarasi ${declaredWeightKg}kg, aktual ${entry.actualWeightKg}kg, ` +
            `selisih ${weightDelta.toFixed(3)}kg (toleransi ${tolerance.toFixed(3)}kg).`;

          const discrepancyData = {
            scValidationStatus: 'DISCREPANCY' as const,
            scActualWeightKg: entry.actualWeightKg,
            scActualQty: entry.actualQty,
            scValidatedAt: now,
            scValidatedById: scUserId,
            scDiscrepancyNotes: discrepancyNotes,
          };

          if (shipment) {
            await tx.returnShipment.update({ where: { id: shipment.id }, data: discrepancyData });
          }
          await tx.returnOrder.update({ where: { id: order.id }, data: discrepancyData });

          await tx.auditLog.create({
            data: {
              entityType: 'ReturnOrder',
              entityId: order.id,
              action: 'SC_VALIDATION_DISCREPANCY',
              newState: { discrepancyNotes },
              performedById: scUserId,
            },
          });

          results.push({ orderId: order.id, outcome: 'DISCREPANCY', discrepancyNotes });
        }
      }

      await tx.warehouseHandoverManifest.update({
        where: { id: manifest.id },
        data: { scConfirmedAt: now },
      });

      return {
        manifestId: manifest.id,
        matchedCount: results.filter((r) => r.outcome === 'MATCHED').length,
        discrepancyCount: results.filter((r) => r.outcome === 'DISCREPANCY').length,
        results,
      };
    });
  }

  /**
   * Resolusi item yang tadinya DISCREPANCY (misal setelah hitung ulang manual).
   * Kalau data baru sudah cocok -> RESOLVED + langsung putaway.
   * Kalau MASIH tidak cocok -> throw Error, TETAP DISCREPANCY (tidak boleh memaksa putaway).
   */
  static async resolveScDiscrepancy(input: ResolveScDiscrepancyInput, scUserId: string) {
    const validated = resolveScDiscrepancySchema.parse(input);
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      const order = await tx.returnOrder.findUnique({ where: { id: validated.orderId } });
      if (!order) {
        throw new Error(`RMA (${validated.orderId}) tidak ditemukan.`);
      }

      const shipment = validated.shipmentId
        ? await tx.returnShipment.findUnique({ where: { id: validated.shipmentId } })
        : null;

      const currentStatus = shipment ? shipment.scValidationStatus : order.scValidationStatus;
      if (currentStatus !== 'DISCREPANCY') {
        throw new Error(
          `Status validasi RMA ${order.rmaNumber} saat ini "${currentStatus}", bukan DISCREPANCY. Tidak bisa diresolusi lewat jalur ini.`
        );
      }

      const declaredWeightKg = shipment ? shipment.weightKg : order.weightKg;
      if (declaredWeightKg == null) {
        throw new Error(`Data berat deklarasi QC untuk RMA ${order.rmaNumber} tidak ditemukan.`);
      }

      const scItems = await getScRouteItems(tx, validated.orderId);
      const expectedQty = totalUnits(scItems);
      const weightDelta = Math.abs(validated.actualWeightKg - declaredWeightKg);
      const tolerance = Math.max(
        WEIGHT_DISCREPANCY_ABSOLUTE_KG,
        declaredWeightKg * WEIGHT_DISCREPANCY_PERCENT
      );
      const isMatch = validated.actualQty === expectedQty && weightDelta <= tolerance;

      if (!isMatch) {
        throw new Error(
          `Data baru masih belum sesuai (expected qty ${expectedQty}, dapat ${validated.actualQty}; ` +
          `selisih berat ${weightDelta.toFixed(3)}kg dari toleransi ${tolerance.toFixed(3)}kg). ` +
          `Tidak bisa diselesaikan, periksa kembali data fisiknya.`
        );
      }

      const resolvedData = {
        scValidationStatus: 'RESOLVED' as const,
        scActualWeightKg: validated.actualWeightKg,
        scActualQty: validated.actualQty,
        scResolvedAt: now,
        scResolvedById: scUserId,
        scDiscrepancyNotes: `${validated.discrepancyResolutionNote} (diselesaikan ${now.toISOString()})`,
        warehouseReceivedAt: now,
        warehouseReceivedById: scUserId,
      };

      if (shipment) {
        await tx.returnShipment.update({ where: { id: shipment.id }, data: resolvedData });
      }
      await tx.returnOrder.update({ where: { id: order.id }, data: resolvedData });

      assertScItemsValid(order.rmaNumber, scItems, validated.items, true);
      for (const itemInput of validated.items) {
        const validatedItem = createDispositionSchema.parse(itemInput);
        await executeDispositionWithinTx(tx, validatedItem, scUserId);
      }

      await tx.auditLog.create({
        data: {
          entityType: 'ReturnOrder',
          entityId: order.id,
          action: 'SC_DISCREPANCY_RESOLVED',
          newState: { actualWeightKg: validated.actualWeightKg, actualQty: validated.actualQty },
          performedById: scUserId,
        },
      });

      return { orderId: order.id, resolvedAt: now.toISOString() };
    });
  }

  /**
   * Ambil semua RMA/shipment yang berstatus DISCREPANCY (belum diselesaikan)
   */
  static async getScDiscrepancies() {
    return await prisma.returnOrder.findMany({
      where: { scValidationStatus: 'DISCREPANCY' },
      orderBy: { scValidatedAt: 'desc' },
      include: {
        returnItems: true,
        shipments: { where: { scValidationStatus: 'DISCREPANCY' } },
      },
    });
  }
}
