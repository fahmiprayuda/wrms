import { lockSequence } from '@/lib/sequence-lock';
import { startOfWibDay, wibDateStamp } from '@/lib/wib';
import { prisma } from '@/lib/prisma';
import { isReQcRound, qcFormName } from '@/lib/qc-form-name';
import { ACTIVE_INSTRUCTION_STATUSES } from '@/lib/rl-instruction';
import { lockOrders } from '@/lib/row-lock';
import { boxesOf } from '@/lib/sc-box';
import { createBoxWithinTx, leaveBoxWithinTx, loadBoxes } from '@/services/sc-box-service';
import { enterStockControlWithinTx, resolvePicWithinTx } from '@/services/stock-control-service';
import type { Prisma } from '@prisma/client';
import { RmaStatus } from '@/types/domain';
import { z } from 'zod';
import { qtySelect, totalPcs, totalUnits } from '@/lib/units';
import { MAX_WEIGHT_KG } from '@/constants/koli';
import { SHIP_OUT_DISPOSITION_TYPES } from '@/constants/rma';
import { countAt, wasOnScRoute } from '@/lib/surat-jalan';
import {
  canReceiveForSc,
  completeChecklistSchema,
  effectiveWeightKg,
  isScPending,
  judgeChecklistEntry,
  OWN_MANIFEST_MESSAGE,
  resolveDiscrepancySchema,
} from '@/lib/sc-checklist';

export const scHandoverItemSchema = z.object({
  orderId: z.string().min(1, 'ID Order wajib diisi.'),
  /** Kosong bila barang tidak ditimbang. */
  weightKg: z
    .number()
    .positive('Berat produk (kg) harus lebih dari 0.')
    .max(MAX_WEIGHT_KG, `Berat produk maksimal ${MAX_WEIGHT_KG} kg.`)
    .nullish()
    .transform((kg) => kg ?? null),
});

export const createScHandoverSchema = z
  .object({
    receivedByScId: z.string().min(1, 'Petugas Stock Control wajib dipilih.'),
    notes: z.string().optional().default(''),
    items: z.array(scHandoverItemSchema).min(1, 'Minimal 1 barang yang diserahkan ke Stock Control.'),
    /** RMA yang masih satu box, berisi ID Order (Issue #123). */
    boxes: z.array(z.array(z.string().min(1)).min(2, 'Satu box bersama minimal berisi 2 RMA.')).optional().default([]),
  })
  .superRefine(({ items, boxes }, ctx) => {
    const handed = new Set(items.map((i) => i.orderId));
    const boxed = boxes.flat();
    const message =
      new Set(boxed).size !== boxed.length
        ? 'Satu RMA hanya boleh berada di satu box.'
        : boxed.some((id) => !handed.has(id))
          ? 'Isi box harus ikut diserahkan semuanya.'
          : null;
    if (message) ctx.addIssue({ code: 'custom', message, path: ['boxes'] });
  });

export type CreateScHandoverInput = z.input<typeof createScHandoverSchema>;

/** Data barang yang dibutuhkan checklist dan discrepancy. */
const scItemSelect = {
  id: true,
  sku: true,
  productName: true,
  ...qtySelect,
  packingStatus: true,
  currentBinId: true,
  scBoxId: true,
  outboundReleasedAt: true,
  dispositionActions: {
    orderBy: { executedAt: 'desc' },
    take: 1,
    select: { actionType: true, executedAt: true },
  },
  inspectionRecords: {
    orderBy: { inspectedAt: 'desc' },
    take: 1,
    select: {
      inspectedAt: true,
      qcCategoryLabel: true,
      notes: true,
      physicalCondition: true,
      inspector: { select: { name: true } },
    },
  },
  investigations: { select: { status: true } },
  instructions: {
    where: { type: 'RE_QC', status: { in: ACTIVE_INSTRUCTION_STATUSES }, sentToQcAt: { not: null } },
    select: { id: true },
  },
} satisfies Prisma.ReturnItemSelect;

const scOrderSelect = {
  id: true,
  rmaNumber: true,
  trackingNumber: true,
  weightKg: true,
  scActualWeightKg: true,
  scDiscrepancyNotes: true,
  scNotes: true,
  returnItems: { orderBy: { createdAt: 'asc' }, select: scItemSelect },
} satisfies Prisma.ReturnOrderSelect;

type ScOrder = Prisma.ReturnOrderGetPayload<{ select: typeof scOrderSelect }>;

const ticketItem = { select: { returnItemId: true } } as const;

const scArrivalSelect = {
  id: true,
  trackingNumber: true,
  shipmentType: true,
  shipmentSeq: true,
  reQcSeq: true,
  boxId: true,
  warehouseHandoverAt: true,
  rlInstruction: ticketItem,
  inspectionRecords: { select: { returnItemId: true } },
} satisfies Prisma.ReturnShipmentSelect;

/** Kedatangan atau putaran QC ulang yang diserahkan ke SC. */
interface ScArrival {
  trackingNumber: string;
  shipmentType: string;
  rlInstruction: { returnItemId: string } | null;
}

const isReQcOnly = (arrivals: { shipmentType: string }[]) => arrivals.length > 0 && arrivals.every(isReQcRound);

/** Kedatangan membawa seluruh isi RMA, sedangkan putaran QC ulang hanya membawa barang di tiketnya (Issue #113). */
const itemsOf = <T extends { id: string }>(items: T[], arrivals: Pick<ScArrival, 'shipmentType' | 'rlInstruction'>[]): T[] =>
  isReQcOnly(arrivals) ? items.filter((i) => arrivals.some((a) => a.rlInstruction?.returnItemId === i.id)) : items;

/** Barang yang sedang di QC untuk QC ulang belum ikut diserahkan, walaupun pernah dinilai sebelumnya. */
const awaitsSc = ({ instructions: atReQc, ...item }: ScOrder['returnItems'][number]) => atReQc.length === 0 && isScPending(item);
const pendingItems = (order: ScOrder) => order.returnItems.filter(awaitsSc);

/** Kedatangan yang hasil QC-nya menunggu diserahkan ke SC. */
function unhandedArrivals<
  T extends ScArrival & { warehouseHandoverAt: Date | null; inspectionRecords: { returnItemId: string }[] }
>(order: ScOrder & { shipments: T[] }): T[] {
  const pending = new Set(pendingItems(order).map((i) => i.id));
  return order.shipments.filter((s) => !s.warehouseHandoverAt && s.inspectionRecords.some((r) => pending.has(r.returnItemId)));
}

/** Belum dicek SC. Data sebelum Issue #21 berstatus PENDING walaupun sudah diterima. */
const awaitingScCheck = { scValidationStatus: 'PENDING', warehouseReceivedAt: null } as const;

function toScEntry(order: ScOrder, weightKg: number | null, arrivals: ScArrival[]) {
  const pending = itemsOf(pendingItems(order), arrivals);
  const items = pending.map((item) => {
    const qc = item.inspectionRecords[0];
    return {
      id: item.id,
      sku: item.sku,
      productName: item.productName,
      quantity: item.quantity,
      pcsPerQty: item.pcsPerQty,
      physicalPcs: item.physicalPcs,
      storage: qc?.qcCategoryLabel ?? null,
      notes: qc?.notes || qc?.physicalCondition || '',
    };
  });
  return {
    orderId: order.id,
    rmaNumber: order.rmaNumber,
    awbs: [...new Set([order.trackingNumber, ...arrivals.map((a) => a.trackingNumber)])],
    isReQc: isReQcOnly(arrivals),
    /** Tanda satu box dari QC, atau hasil koreksi SC (Issue #123). */
    boxId: pending.find((i) => i.scBoxId)?.scBoxId ?? null,
    weightKg,
    quantity: totalUnits(items),
    /** Total pcs menurut QC, atau null bila isinya tidak dicatat (Issue #115). */
    physicalPcs: totalPcs(items),
    items,
  };
}

/** Urutan tetap untuk checklist, Riwayat, dan surat jalan. Urutan dari database berubah setelah barisnya diperbarui. */
const byRmaNumber = (a: { rmaNumber: string }, b: { rmaNumber: string }) =>
  a.rmaNumber.localeCompare(b.rmaNumber, 'en', { numeric: true });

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
      handedOverBy: { select: { id: true, name: true } },
      returnShipments: {
        where: awaitingScCheck,
        orderBy: { shipmentSeq: 'asc' },
        select: {
          trackingNumber: true,
          shipmentType: true,
          rlInstruction: ticketItem,
          weightKg: true,
          returnOrder: { select: scOrderSelect },
        },
      },
      returnOrders: {
        where: { ...awaitingScCheck, shipments: { none: {} } },
        select: scOrderSelect,
      },
    },
  });

  const checklists = manifests.map(({ returnShipments, returnOrders, ...manifest }) => {
    const byOrder = new Map<string, typeof returnShipments>();
    for (const s of returnShipments) byOrder.set(s.returnOrder.id, [...(byOrder.get(s.returnOrder.id) ?? []), s]);
    const entries = [
      ...[...byOrder.values()].map((list) =>
        toScEntry(list[0].returnOrder, list[0].weightKg, list)
      ),
      ...returnOrders.map((o) => toScEntry(o, o.weightKg, [])),
    ];
    // Barang bisa dialihkan ke ship-out setelah manifest dibuat, jadi RMA-nya tidak dicek SC lagi.
    return { ...manifest, entries: entries.filter((e) => e.items.length > 0).sort(byRmaNumber) };
  });

  // Isi box yang lain bisa sudah di rak bila yang dicek adalah paket susulan.
  const boxes = await loadBoxes(checklists.flatMap((m) => m.entries.map((e) => ({ scBoxId: e.boxId }))), tx);
  return checklists.map((m) => ({
    ...m,
    entries: m.entries.map(({ boxId, ...e }) => ({ ...e, box: boxes.get(boxId ?? '')?.box ?? null })),
  }));
}

const person = { select: { name: true } } as const;

const scManifestOrderSelect = {
  id: true,
  rmaNumber: true,
  returnItems: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      sku: true,
      productName: true,
      ...qtySelect,
      createdAt: true,
      outboundReleasedAt: true,
      packerHandoverAt: true,
      dispositionActions: {
        where: { actionType: { in: [...SHIP_OUT_DISPOSITION_TYPES] } },
        select: { executedAt: true },
      },
      inspectionRecords: {
        orderBy: { inspectedAt: 'desc' },
        select: {
          inspectedAt: true,
          qcCategoryLabel: true,
          notes: true,
          physicalCondition: true,
          physicalQuantity: true,
          pcsPerQty: true,
          physicalPcs: true,
        },
      },
    },
  },
} satisfies Prisma.ReturnOrderSelect;

/** Data manifest untuk Riwayat dan surat jalan. */
export const scManifestInclude = {
  handedOverBy: person,
  returnShipments: {
    orderBy: { shipmentSeq: 'asc' },
    select: {
      shipmentType: true,
      rlInstruction: ticketItem,
      weightKg: true,
      scNotes: true,
      scValidationStatus: true,
      scValidatedBy: person,
      returnOrder: { select: scManifestOrderSelect },
    },
  },
  returnOrders: {
    where: { shipments: { none: {} } },
    select: { ...scManifestOrderSelect, weightKg: true, scNotes: true, scValidationStatus: true, scValidatedBy: person },
  },
} satisfies Prisma.WarehouseHandoverManifestInclude;

type ScManifest = Prisma.WarehouseHandoverManifestGetPayload<{ include: typeof scManifestInclude }>;

/** Isi manifest seperti saat diserahkan. Barang yang berubah atau datang lagi setelahnya tidak ikut. */
export function scManifestRows(m: ScManifest) {
  // Satu RMA bisa punya beberapa kedatangan di manifest yang sama: barang ditulis sekali.
  const orders = new Map(
    [
      ...m.returnOrders.map((o) => ({ ...o, returnOrder: o })),
      ...m.returnShipments,
    ].map((row) => [row.returnOrder.id, row])
  );
  const sorted = [...orders.values()].sort((a, b) => byRmaNumber(a.returnOrder, b.returnOrder));
  return sorted.flatMap((row) => {
    const arrivals = m.returnShipments.filter((s) => s.returnOrder.id === row.returnOrder.id);
    return itemsOf(row.returnOrder.returnItems, arrivals)
      .filter((i) => wasOnScRoute({ ...i, shipOutDecidedAt: i.dispositionActions.map((a) => a.executedAt) }, m.createdAt))
      .map((i, index) => {
        const qc = i.inspectionRecords.find((r) => r.inspectedAt <= m.createdAt);
        return {
          orderId: row.returnOrder.id,
          rmaNumber: row.returnOrder.rmaNumber,
          isReQc: isReQcOnly(arrivals),
          sku: i.sku,
          productName: i.productName,
          ...countAt(i, m.createdAt),
          storage: qc?.qcCategoryLabel ?? null,
          notes: qc?.notes || qc?.physicalCondition || '',
          weightKg: row.weightKg,
          /** Catatan SC berlaku per RMA, jadi hanya ditulis di baris pertamanya. */
          scNotes: index === 0 ? row.scNotes : null,
          isFirstOfRma: index === 0,
          // Selisih yang sudah selesai berstatus RESOLVED, jadi tandanya tetap ada saat dicetak ulang.
          held: row.scValidationStatus === 'DISCREPANCY' || row.scValidationStatus === 'RESOLVED',
        };
      });
  });
}

/** Petugas yang menyelesaikan checklist, atau null bila belum. */
export const scCheckerName = (m: {
  returnShipments: { scValidatedBy: { name: string } | null }[];
  returnOrders: { scValidatedBy: { name: string } | null }[];
}): string | null => [...m.returnShipments, ...m.returnOrders].find((r) => r.scValidatedBy)?.scValidatedBy?.name ?? null;

const STALE_CHECKLIST = 'Data checklist sudah berubah atau sudah diproses. Muat ulang halaman.';

const scDiscrepancySelect = {
  ...scOrderSelect,
  warehouseHandoverById: true,
  scValidatedAt: true,
  shipments: {
    where: { scValidationStatus: 'DISCREPANCY' },
    select: {
      scValidatedAt: true,
      trackingNumber: true,
      shipmentType: true,
      rlInstruction: ticketItem,
      weightKg: true,
      scActualWeightKg: true,
      scDiscrepancyNotes: true,
      scNotes: true,
      warehouseHandoverById: true,
    },
  },
} satisfies Prisma.ReturnOrderSelect;

/** Yang menyerahkan RMA selisih ini. Data lama mencatatnya di RMA, bukan di kedatangan. */
function discrepancyGiverIds(order: Prisma.ReturnOrderGetPayload<{ select: typeof scDiscrepancySelect }>): string[] {
  const rows = order.shipments.length > 0 ? order.shipments : [order];
  return rows.flatMap((r) => r.warehouseHandoverById ?? []);
}

/**
 * Sesuaikan status selisih setelah hasil QC diubah (Issue #69). Selisih selesai bila semua barangnya
 * beralih ke ship-out, dan dibuka lagi bila barangnya kembali ke jalur SC tanpa pernah diterima.
 * Hasil QC ulang hanya menyangkut putarannya sendiri, jadi serah terima sebelumnya tidak ikut berubah.
 */
export async function syncDiscrepancyAfterQcEdit(
  tx: Prisma.TransactionClient,
  orderId: string,
  userId: string,
  reQcShipmentId?: string
) {
  const order = await tx.returnOrder.findUniqueOrThrow({ where: { id: orderId }, select: scOrderSelect });
  const hasScItems = order.returnItems.some(awaitsSc);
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

  const shipments = await tx.returnShipment.updateMany({
    where: { returnOrderId: orderId, ...(reQcShipmentId ? { id: reQcShipmentId } : {}), ...from },
    data,
  });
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
   * Ambil daftar barang yang sudah selesai di-QC (GRADED) dan siap diserahkan ke Stock Control,
   * yang paling lama menunggu di atas.
   */
  static async getReadyForScHandover() {
    const orders = await prisma.returnOrder.findMany({
      where: {
        status: {
          in: [RmaStatus.GRADED, RmaStatus.DISPOSITION_PENDING, RmaStatus.SETTLED],
        },
        // Order yang SEMUA item-nya ship-out (packingStatus != NOT_APPLICABLE, diputuskan di QC)
        // jalurnya QC -> Packer, jadi tidak muncul di sini. Order campuran tetap muncul, tetapi
        // hanya barang jalur-SC yang dihitung/divalidasi (lihat isScPending).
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
      select: {
        ...scOrderSelect,
        shipments: { select: scArrivalSelect },
      },
    });

    return orders
      .flatMap((order) => {
        const arrivals = unhandedArrivals(order);
        if (order.shipments.length > 0 && arrivals.length === 0) return [];
        const entry = toScEntry(order, null, arrivals);
        const qc = itemsOf(pendingItems(order), arrivals)
          .flatMap((i) => i.inspectionRecords)
          .sort((x, y) => y.inspectedAt.getTime() - x.inspectedAt.getTime())[0];
        if (!qc) return [];
        return [
          {
            ...entry,
            /** Kedatangan yang ikut diserahkan sekaligus. */
            arrivalCount: arrivals.length,
            /** Isian awal tanda satu box: box dari kurir, atau box di rak sebelum QC ulang. */
            arrivalBoxId: arrivals.findLast((a) => a.boxId)?.boxId ?? null,
            inspectedAt: qc.inspectedAt,
            inspectorName: qc.inspector.name,
          },
        ];
      })
      .sort((x, y) => x.inspectedAt.getTime() - y.inspectedAt.getTime());
  }

  /**
   * Ambil daftar manifest serah terima QC -> Stock Control (SC-MNF-...)
   */
  static async getWarehouseManifests() {
    const manifests = await prisma.warehouseHandoverManifest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: scManifestInclude,
    });
    return manifests.map((m) => ({
      id: m.id,
      manifestNumber: m.manifestNumber,
      createdAt: m.createdAt,
      handedOverByName: m.handedOverBy.name,
      receiverName: scCheckerName(m) ?? m.receivedByScName,
      totalPackages: m.totalPackages,
      totalWeightKg: m.totalWeightKg || null,
      rows: scManifestRows(m),
    }));
  }

  /**
   * Buat Manifest Serah Terima QC -> Stock Control beserta berat (kg) per RMA bila ditimbang.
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
        select: { id: true, name: true, role: true, isActive: true },
      });

      if (scUser?.id === handedOverById) throw new Error('Penerima harus petugas lain, bukan yang menyerahkan.');
      if (!scUser?.isActive || !canReceiveForSc(scUser, handedOverById)) {
        throw new Error('Penerima harus Operator atau Warehouse Lead yang aktif.');
      }

      const dateStr = wibDateStamp(now);
      const todayStart = startOfWibDay(now);

      await lockSequence(tx, 'SC-MNF');
      const countToday = await tx.warehouseHandoverManifest.count({
        where: { createdAt: { gte: todayStart } },
      });
      const manifestNumber = `SC-MNF-${dateStr}-${String(countToday + 1).padStart(4, '0')}`;

      const totalWeightKg = Number(
        validated.items.reduce((acc, it) => acc + (it.weightKg ?? 0), 0).toFixed(3)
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

      const itemIdsByOrder = new Map<string, string[]>();
      const rmaByOrder = new Map<string, string>();
      for (const item of validated.items) {
        const ord = await tx.returnOrder.findUnique({
          where: { id: item.orderId },
          select: { ...scOrderSelect, warehouseHandoverAt: true, shipments: { select: scArrivalSelect } },
        });
        if (!ord) {
          throw new Error(`RMA (${item.orderId}) tidak ditemukan.`);
        }
        const arrivals = unhandedArrivals(ord);
        const hasArrivals = ord.shipments.length > 0;
        if (hasArrivals ? arrivals.length === 0 : ord.warehouseHandoverAt) {
          throw new Error(`RMA ${ord.rmaNumber} sudah diserahkan ke Stock Control atau belum punya hasil QC baru.`);
        }
        const { items } = toScEntry(ord, null, arrivals);
        itemIdsByOrder.set(ord.id, items.map((i) => i.id));
        rmaByOrder.set(ord.id, ord.rmaNumber);
        if (items.length === 0) {
          throw new Error(
            `RMA ${ord.rmaNumber} tidak punya barang untuk Stock Control. Barang ship-out diserahkan lewat QC → Packer.`
          );
        }

        const handover = {
          weightKg: item.weightKg,
          warehouseHandoverAt: now,
          warehouseHandoverById: handedOverById,
          warehouseHandoverManifestId: manifest.id,
        };
        await tx.returnOrder.update({ where: { id: ord.id }, data: handover });
        await tx.returnShipment.updateMany({ where: { id: { in: arrivals.map((s) => s.id) } }, data: handover });

        await tx.auditLog.create({
          data: {
            entityType: 'ReturnOrder',
            entityId: ord.id,
            action: 'HANDOVER_TO_STOCK_CONTROL',
            newState: {
              manifestNumber,
              weightKg: item.weightKg,
              receivedByScName: scUser.name,
              ...(isReQcOnly(arrivals) ? { form: arrivals.map(qcFormName).join(', ') } : {}),
            },
            performedById: handedOverById,
          },
        });
      }

      // Paket susulan tidak mengubah tanda barang utamanya, yang masih satu box di rak.
      for (const box of validated.boxes) {
        const itemIds = box.flatMap((orderId) => itemIdsByOrder.get(orderId) ?? []);
        await createBoxWithinTx(tx, itemIds);
        const boxWith = box.map((orderId) => rmaByOrder.get(orderId)!).sort();
        await tx.auditLog.createMany({
          data: itemIds.map((entityId) => ({
            entityType: 'ReturnItem',
            entityId,
            action: 'SC_BOX_MARKED',
            newState: { manifestNumber, rmaNumbers: boxWith },
            performedById: handedOverById,
          })),
        });
      }

      return { id: manifest.id, manifestNumber };
    });
  }

  /** Manifest yang masih punya RMA belum dicek SC. */
  static async getPendingChecklists(manifestId?: string) {
    return (await loadPendingChecklists(prisma, manifestId)).filter((m) => m.entries.length > 0);
  }

  /**
   * Selesaikan checklist satu manifest (Issue #67). RMA cocok diterima SC dan menunggu putaway;
   * RMA selisih atau tidak dicentang ditahan di Discrepancy tanpa menahan yang lain.
   */
  static async completeChecklist(input: unknown, scUserId: string) {
    const { manifestId, entries, unlistedCodes, scNotes, picId } = completeChecklistSchema.parse(input);
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      const [manifest] = await loadPendingChecklists(tx, manifestId);
      if (!manifest || manifest.entries.length === 0) throw new Error(STALE_CHECKLIST);

      if (manifest.handedOverBy.id === scUserId) throw new Error(OWN_MANIFEST_MESSAGE);
      const picIn = await resolvePicWithinTx(tx, picId, scUserId, [manifest.handedOverBy.id]);

      const answers = new Map(entries.map((e) => [e.orderId, e]));
      const notes = new Map(scNotes.map((n) => [n.orderId, n.note]));
      const listed = new Set(manifest.entries.map((e) => e.orderId));
      if ([...entries, ...scNotes].some((e) => !listed.has(e.orderId))) throw new Error(STALE_CHECKLIST);

      const judged = manifest.entries.map((row) => {
        const outcome = judgeChecklistEntry(row.rmaNumber, row, answers.get(row.orderId));
        return { row, outcome, matched: outcome.status === 'MATCHED' };
      });
      // Isi box yang diterima SC dari manifest ini. RMA selisih ditahan, jadi tidak dihitung.
      const receivedBoxes = boxesOf(
        judged.filter((j) => j.matched).map(({ row }) => ({ rmaNumber: row.rmaNumber, boxId: row.box?.id ?? null }))
      );

      let matchedCount = 0;
      for (const { row, outcome, matched } of judged) {
        const data = {
          scValidationStatus: outcome.status,
          scActualQty: outcome.actualQty,
          scActualWeightKg: outcome.actualWeightKg,
          scDiscrepancyNotes: outcome.notes,
          scNotes: notes.get(row.orderId) ?? null,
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
            previousState: { quantity: row.quantity, physicalPcs: row.physicalPcs, weightKg: row.weightKg },
            newState: {
              manifestNumber: manifest.manifestNumber,
              actualQty: outcome.actualQty,
              actualWeightKg: outcome.actualWeightKg,
              notes: outcome.notes,
              scNotes: data.scNotes,
              // Dibaca surat jalan, karena tanda box di barangnya berubah setelah dipindah atau keluar (Issue #125).
              ...(matched ? { boxRmaNumbers: receivedBoxes.get(row.box?.id ?? '')?.rmaNumbers ?? [] } : {}),
            },
            performedById: scUserId,
          },
        });
        if (matched) {
          await enterStockControlWithinTx(tx, row.items, { picId: picIn, at: now });
          matchedCount += 1;
        } else {
          // RMA selisih ditahan sendiri, supaya isi box yang lain tetap bisa disimpan.
          await leaveBoxWithinTx(tx, row.items.map((i) => i.id));
        }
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
    const { orderId, countedQty, countedPcs, reweighedKg, note, picId } = resolveDiscrepancySchema.parse(input);
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      const order = await tx.returnOrder.findUnique({ where: { id: orderId }, select: scDiscrepancySelect });
      if (!order) throw new Error(`RMA (${orderId}) tidak ditemukan.`);
      const giverIds = discrepancyGiverIds(order);
      if (giverIds.includes(scUserId)) throw new Error(OWN_MANIFEST_MESSAGE);
      const picIn = await resolvePicWithinTx(tx, picId, scUserId, giverIds);

      const { quantity: expectedQty, physicalPcs: expectedPcs, items } = toScEntry(order, null, order.shipments);
      if (countedQty !== expectedQty) {
        throw new Error(`RMA ${order.rmaNumber}: qty fisik ${countedQty} masih beda dengan data ${expectedQty}.`);
      }
      if (expectedPcs !== null && countedPcs !== expectedPcs) {
        throw new Error(
          countedPcs === undefined
            ? `RMA ${order.rmaNumber}: isi hasil hitung pcs. Data QC ${expectedPcs} pcs.`
            : `RMA ${order.rmaNumber}: isi fisik ${countedPcs} pcs masih beda dengan data ${expectedPcs} pcs.`
        );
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
      await enterStockControlWithinTx(tx, items, { picId: picIn, at: now });

      await tx.auditLog.create({
        data: {
          entityType: 'ReturnOrder',
          entityId: orderId,
          action: 'SC_DISCREPANCY_RESOLVED',
          previousState: { weightKg: effectiveWeightKg(order), notes: order.scDiscrepancyNotes },
          newState: { actualQty: countedQty, actualPcs: countedPcs ?? null, weightKg: reweighedKg ?? effectiveWeightKg(order), note },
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
      select: scDiscrepancySelect,
    });
    return orders.map((order) => {
      const source = order.shipments[0] ?? order;
      return {
        handedOverByIds: discrepancyGiverIds(order),
        ...toScEntry(order, source.weightKg, order.shipments),
        reweighedKg: source.scActualWeightKg,
        discrepancyNotes: source.scDiscrepancyNotes,
        scNotes: source.scNotes,
        /** Sejak kapan ditahan. */
        heldAt: source.scValidatedAt,
      };
    });
  }
}
