import { lockSequence } from '@/lib/sequence-lock';
import { startOfWibDay, wibDateStamp } from '@/lib/wib';
import { prisma } from '@/lib/prisma';
import { lockOrders } from '@/lib/row-lock';
import type { Prisma } from '@prisma/client';
import { RmaStatus } from '@/types/domain';
import { z } from 'zod';
import { totalUnits } from '@/lib/units';
import {
  completeChecklistSchema,
  effectiveWeightKg,
  isScPending,
  judgeChecklistEntry,
  resolveDiscrepancySchema,
} from '@/lib/sc-checklist';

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

/** Data barang yang dibutuhkan checklist dan discrepancy. */
const scItemSelect = {
  id: true,
  sku: true,
  productName: true,
  quantity: true,
  packingStatus: true,
  currentBinId: true,
  outboundReleasedAt: true,
  dispositionActions: {
    orderBy: { executedAt: 'desc' },
    take: 1,
    select: { actionType: true, executedAt: true },
  },
  inspectionRecords: {
    orderBy: { inspectedAt: 'desc' },
    take: 1,
    select: { inspectedAt: true, qcCategoryLabel: true, notes: true, physicalCondition: true },
  },
  investigations: { select: { status: true } },
} satisfies Prisma.ReturnItemSelect;

const scOrderSelect = {
  id: true,
  rmaNumber: true,
  trackingNumber: true,
  weightKg: true,
  scActualWeightKg: true,
  scDiscrepancyNotes: true,
  returnItems: { orderBy: { createdAt: 'asc' }, select: scItemSelect },
} satisfies Prisma.ReturnOrderSelect;

type ScOrder = Prisma.ReturnOrderGetPayload<{ select: typeof scOrderSelect }>;

/** Belum dicek SC. Data sebelum Issue #21 berstatus PENDING walaupun sudah diterima. */
const awaitingScCheck = { scValidationStatus: 'PENDING', warehouseReceivedAt: null } as const;

function toScEntry(order: ScOrder, weightKg: number | null, awbs: string[]) {
  const items = order.returnItems.filter(isScPending).map((item) => {
    const qc = item.inspectionRecords[0];
    return {
      id: item.id,
      sku: item.sku,
      productName: item.productName,
      quantity: item.quantity,
      storage: qc?.qcCategoryLabel ?? null,
      notes: qc?.notes || qc?.physicalCondition || '',
    };
  });
  return {
    orderId: order.id,
    rmaNumber: order.rmaNumber,
    awbs: [...new Set([order.trackingNumber, ...awbs])],
    weightKg,
    quantity: totalUnits(items),
    items,
  };
}

/** Satu RMA bisa punya beberapa kedatangan di satu manifest, tetapi barangnya dicek sekali. */
async function loadPendingChecklists(tx: Prisma.TransactionClient, manifestId?: string) {
  const manifests = await tx.warehouseHandoverManifest.findMany({
    where: {
      id: manifestId,
      OR: [
        { returnShipments: { some: awaitingScCheck } },
        { returnOrders: { some: { ...awaitingScCheck, shipments: { none: {} } } } },
      ],
    },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      manifestNumber: true,
      createdAt: true,
      receivedByScName: true,
      handedOverBy: { select: { name: true } },
      returnShipments: {
        where: awaitingScCheck,
        orderBy: { shipmentSeq: 'asc' },
        select: { trackingNumber: true, weightKg: true, returnOrder: { select: scOrderSelect } },
      },
      returnOrders: {
        where: { ...awaitingScCheck, shipments: { none: {} } },
        select: scOrderSelect,
      },
    },
  });

  return manifests.map(({ returnShipments, returnOrders, ...manifest }) => {
    const byOrder = new Map<string, typeof returnShipments>();
    for (const s of returnShipments) byOrder.set(s.returnOrder.id, [...(byOrder.get(s.returnOrder.id) ?? []), s]);
    const entries = [
      ...[...byOrder.values()].map((list) =>
        toScEntry(list[0].returnOrder, list[0].weightKg, list.map((s) => s.trackingNumber))
      ),
      ...returnOrders.map((o) => toScEntry(o, o.weightKg, [])),
    ];
    // Barang bisa dialihkan ke ship-out setelah manifest dibuat, jadi RMA-nya tidak dicek SC lagi.
    return { ...manifest, entries: entries.filter((e) => e.items.length > 0) };
  });
}

const STALE_CHECKLIST = 'Data checklist sudah berubah atau sudah diproses. Muat ulang halaman.';

/**
 * Sesuaikan status selisih setelah hasil QC diubah (Issue #69). Selisih selesai bila semua barangnya
 * beralih ke ship-out, dan dibuka lagi bila barangnya kembali ke jalur SC tanpa pernah diterima.
 */
export async function syncDiscrepancyAfterQcEdit(tx: Prisma.TransactionClient, orderId: string, userId: string) {
  const order = await tx.returnOrder.findUniqueOrThrow({ where: { id: orderId }, select: scOrderSelect });
  const hasScItems = order.returnItems.some(isScPending);
  const from = hasScItems
    ? { scValidationStatus: 'RESOLVED' as const, warehouseReceivedAt: null }
    : { scValidationStatus: 'DISCREPANCY' as const };
  const data = hasScItems
    ? {
        scValidationStatus: 'DISCREPANCY' as const,
        scDiscrepancyNotes: 'Action QC diubah kembali ke jalur Stock Control. Cek ulang fisiknya.',
        scResolvedAt: null,
        scResolvedById: null,
      }
    : { scValidationStatus: 'RESOLVED' as const, scResolvedAt: new Date(), scResolvedById: userId };

  const shipments = await tx.returnShipment.updateMany({ where: { returnOrderId: orderId, ...from }, data });
  const orders = await tx.returnOrder.updateMany({
    where: { id: orderId, ...(shipments.count === 0 ? { ...from, shipments: { none: {} } } : {}) },
    data,
  });
  if (orders.count === 0) return;

  await tx.auditLog.create({
    data: {
      entityType: 'ReturnOrder',
      entityId: orderId,
      action: hasScItems ? 'SC_DISCREPANCY_REOPENED' : 'SC_DISCREPANCY_RESOLVED',
      previousState: { notes: order.scDiscrepancyNotes },
      newState: { note: hasScItems ? 'Action QC kembali ke jalur Stock Control' : 'Action QC diubah menjadi ship-out' },
      performedById: userId,
    },
  });
}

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

    return await prisma.$transaction(async (tx) => {
      await lockOrders(tx, validated.items.map((i) => i.orderId));
      // Diambil setelah kunci didapat: surat jalan memuat hasil QC sampai waktu ini.
      const now = new Date();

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
          createdAt: now,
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

  /** Manifest yang masih punya RMA belum dicek SC. */
  static async getPendingChecklists() {
    return (await loadPendingChecklists(prisma)).filter((m) => m.entries.length > 0);
  }

  /**
   * Selesaikan checklist satu manifest (Issue #67). RMA cocok diterima SC dan menunggu putaway;
   * RMA selisih atau tidak dicentang ditahan di Discrepancy tanpa menahan yang lain.
   */
  static async completeChecklist(input: unknown, scUserId: string) {
    const { manifestId, entries, unlistedCodes } = completeChecklistSchema.parse(input);
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      const [manifest] = await loadPendingChecklists(tx, manifestId);
      if (!manifest || manifest.entries.length === 0) throw new Error(STALE_CHECKLIST);

      const answers = new Map(entries.map((e) => [e.orderId, e]));
      const listed = new Set(manifest.entries.map((e) => e.orderId));
      if (entries.some((e) => !listed.has(e.orderId))) throw new Error(STALE_CHECKLIST);

      let matchedCount = 0;
      for (const row of manifest.entries) {
        const outcome = judgeChecklistEntry(row.rmaNumber, row, answers.get(row.orderId));
        const matched = outcome.status === 'MATCHED';
        const data = {
          scValidationStatus: outcome.status,
          scActualQty: outcome.actualQty,
          scActualWeightKg: outcome.actualWeightKg,
          scDiscrepancyNotes: outcome.notes,
          scValidatedAt: now,
          scValidatedById: scUserId,
          ...(matched ? { warehouseReceivedAt: now, warehouseReceivedById: scUserId } : {}),
        };

        // Syarat di klausa update supaya manifest yang sama tidak diproses dua kali.
        const shipments = await tx.returnShipment.updateMany({
          where: { returnOrderId: row.orderId, warehouseHandoverManifestId: manifestId, ...awaitingScCheck },
          data,
        });
        const orders = await tx.returnOrder.updateMany({
          where: {
            id: row.orderId,
            ...(shipments.count === 0 ? { ...awaitingScCheck, shipments: { none: {} } } : {}),
          },
          data,
        });
        if (orders.count === 0) throw new Error(STALE_CHECKLIST);

        await tx.auditLog.create({
          data: {
            entityType: 'ReturnOrder',
            entityId: row.orderId,
            action: matched ? 'SC_VALIDATION_MATCHED' : 'SC_VALIDATION_DISCREPANCY',
            previousState: { quantity: row.quantity, weightKg: row.weightKg },
            newState: {
              manifestNumber: manifest.manifestNumber,
              actualQty: outcome.actualQty,
              actualWeightKg: outcome.actualWeightKg,
              notes: outcome.notes,
            },
            performedById: scUserId,
          },
        });
        if (matched) matchedCount += 1;
      }

      await tx.warehouseHandoverManifest.update({ where: { id: manifestId }, data: { scConfirmedAt: now } });

      const discrepancyCount = manifest.entries.length - matchedCount;
      await tx.auditLog.create({
        data: {
          entityType: 'WarehouseHandoverManifest',
          entityId: manifestId,
          action: 'SC_CHECKLIST_COMPLETED',
          newState: { manifestNumber: manifest.manifestNumber, matchedCount, discrepancyCount, unlistedCodes },
          performedById: scUserId,
        },
      });

      return { manifestNumber: manifest.manifestNumber, matchedCount, discrepancyCount };
    }, { timeout: 30_000 });
  }

  /**
   * Selesaikan selisih setelah fisik atau datanya benar, lalu barang masuk antrean putaway.
   * Berat hasil timbang ulang menjadi berat yang berlaku (lihat effectiveWeightKg).
   */
  static async resolveScDiscrepancy(input: unknown, scUserId: string) {
    const { orderId, countedQty, reweighedKg, note } = resolveDiscrepancySchema.parse(input);
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      const order = await tx.returnOrder.findUnique({ where: { id: orderId }, select: scOrderSelect });
      if (!order) throw new Error(`RMA (${orderId}) tidak ditemukan.`);

      const expectedQty = toScEntry(order, null, []).quantity;
      if (countedQty !== expectedQty) {
        throw new Error(`RMA ${order.rmaNumber}: qty fisik ${countedQty} masih beda dengan data ${expectedQty}.`);
      }

      const data = {
        scValidationStatus: 'RESOLVED' as const,
        scActualQty: countedQty,
        ...(reweighedKg !== undefined ? { scActualWeightKg: reweighedKg } : {}),
        scDiscrepancyNotes: [order.scDiscrepancyNotes, `Penyelesaian: ${note}`].filter(Boolean).join(' '),
        scResolvedAt: now,
        scResolvedById: scUserId,
        warehouseReceivedAt: now,
        warehouseReceivedById: scUserId,
      };
      const shipments = await tx.returnShipment.updateMany({
        where: { returnOrderId: orderId, scValidationStatus: 'DISCREPANCY' },
        data,
      });
      const orders = await tx.returnOrder.updateMany({
        where: { id: orderId, ...(shipments.count === 0 ? { scValidationStatus: 'DISCREPANCY' } : {}) },
        data,
      });
      if (orders.count === 0) throw new Error(`RMA ${order.rmaNumber} sudah tidak berstatus selisih. Muat ulang halaman.`);

      await tx.auditLog.create({
        data: {
          entityType: 'ReturnOrder',
          entityId: orderId,
          action: 'SC_DISCREPANCY_RESOLVED',
          previousState: { weightKg: effectiveWeightKg(order), notes: order.scDiscrepancyNotes },
          newState: { actualQty: countedQty, weightKg: reweighedKg ?? effectiveWeightKg(order), note },
          performedById: scUserId,
        },
      });

      return { rmaNumber: order.rmaNumber };
    });
  }

  /** RMA yang ditahan karena selisih dan belum diselesaikan. */
  static async getScDiscrepancies() {
    const orders = await prisma.returnOrder.findMany({
      where: {
        OR: [{ scValidationStatus: 'DISCREPANCY' }, { shipments: { some: { scValidationStatus: 'DISCREPANCY' } } }],
      },
      orderBy: { scValidatedAt: 'asc' },
      select: {
        ...scOrderSelect,
        shipments: {
          where: { scValidationStatus: 'DISCREPANCY' },
          select: { weightKg: true, scActualWeightKg: true, scDiscrepancyNotes: true },
        },
      },
    });
    return orders.map(({ shipments, ...order }) => {
      const source = shipments[0] ?? order;
      return {
        ...toScEntry(order, source.weightKg, []),
        reweighedKg: source.scActualWeightKg,
        discrepancyNotes: source.scDiscrepancyNotes,
      };
    });
  }
}
