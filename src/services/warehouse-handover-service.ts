import { lockSequence } from '@/lib/sequence-lock';
import { startOfWibDay, wibDateStamp } from '@/lib/wib';
import { prisma } from '@/lib/prisma';
import { isReQcRound, qcFormName } from '@/lib/qc-form-name';
import { ACTIVE_INSTRUCTION_STATUSES } from '@/lib/rl-instruction';
import { originLabel, originSelect } from '@/lib/package-content';
import { lockOrdersOfItems } from '@/lib/row-lock';
import { boxesOf, sameRmaInBoxProblem } from '@/lib/sc-box';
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
  scGroups,
  type ScGroup,
} from '@/lib/sc-checklist';

export const scHandoverItemSchema = z.object({
  returnItemId: z.string().min(1, 'ID barang wajib diisi.'),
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
    /** Barang yang masih satu box, berisi ID barang (Issue #123). */
    boxes: z.array(z.array(z.string().min(1)).min(2, 'Satu box bersama minimal berisi 2 RMA.')).optional().default([]),
  })
  .superRefine(({ items, boxes }, ctx) => {
    const handed = new Set(items.map((i) => i.returnItemId));
    const boxed = boxes.flat();
    const message =
      new Set(boxed).size !== boxed.length
        ? 'Satu barang hanya boleh berada di satu box.'
        : boxed.some((id) => !handed.has(id))
          ? 'Isi box harus ikut diserahkan semuanya.'
          : null;
    if (message) ctx.addIssue({ code: 'custom', message, path: ['boxes'] });
  });

export type CreateScHandoverInput = z.input<typeof createScHandoverSchema>;

/** Data barang yang dibutuhkan checklist dan discrepancy. */
const scItemSelect = {
  id: true,
  arrivalId: true,
  mergedIntoId: true,
  ...originSelect,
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
type ScItem = ScOrder['returnItems'][number];

/** Barang di tiket QC ulang, beserta resi paket yang disatukan di sana. */
const ticketItem = { select: { returnItemId: true, mergingArrivals: { select: { trackingNumber: true } } } } as const;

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
  id: string;
  trackingNumber: string;
  shipmentType: string;
  rlInstruction: { returnItemId: string; mergingArrivals: { trackingNumber: string }[] } | null;
}

const isReQcOnly = (arrivals: { shipmentType: string }[]) => arrivals.length > 0 && arrivals.every(isReQcRound);

/** Barang yang sedang di QC untuk QC ulang belum ikut diserahkan, walaupun pernah dinilai sebelumnya. */
const awaitsSc = ({ instructions: atReQc, ...item }: ScItem) => atReQc.length === 0 && isScPending(item);

/** Kedatangan yang hasil QC-nya menunggu diserahkan ke SC. */
function unhandedArrivals<
  T extends ScArrival & { warehouseHandoverAt: Date | null; inspectionRecords: { returnItemId: string }[] }
>(order: ScOrder & { shipments: T[] }): T[] {
  const pending = new Set(order.returnItems.filter(awaitsSc).map((i) => i.id));
  return order.shipments.filter((s) => !s.warehouseHandoverAt && s.inspectionRecords.some((r) => pending.has(r.returnItemId)));
}

/** Belum dicek SC. Data sebelum Issue #21 berstatus PENDING walaupun sudah diterima. */
const awaitingScCheck = { scValidationStatus: 'PENDING', warehouseReceivedAt: null } as const;

/** Satu baris di layar SC: satu barang beserta kedatangan yang membawanya (Issue #139). */
function toScEntry(order: ScOrder, { returnItemId, items: carried, arrivals }: ScGroup<ScItem, ScArrival>, weightKg: number | null) {
  const pending = carried.filter(awaitsSc);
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
  const awbs = arrivals.flatMap((a) => [a.trackingNumber, ...(a.rlInstruction?.mergingArrivals ?? []).map((m) => m.trackingNumber)]);
  return {
    returnItemId,
    orderId: order.id,
    rmaNumber: order.rmaNumber,
    /** Keterangan untuk barang dari paket susulan. */
    origin: originLabel(carried[0]),
    awbs: [...new Set(awbs.length > 0 ? awbs : [order.trackingNumber])],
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

/** Satu barang bisa punya beberapa kedatangan di satu manifest (data lama), tetapi dicek sekali. */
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
          id: true,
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
      ...[...byOrder.values()].flatMap((list) =>
        scGroups(list[0].returnOrder.returnItems, list).map((group) => ({
          ...toScEntry(list[0].returnOrder, group, group.arrivals[0].weightKg),
          arrivalIds: group.arrivals.map((a) => a.id),
          onOrder: mirrorsOnOrder(group.items),
        }))
      ),
      ...returnOrders.flatMap((o) => scGroups(o.returnItems, []).map((group) => ({ ...toScEntry(o, group, o.weightKg), arrivalIds: [], onOrder: true }))),
    ];
    // Barang bisa dialihkan ke ship-out setelah manifest dibuat, jadi tidak dicek SC lagi.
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
      arrivalId: true,
      ...originSelect,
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
      id: true,
      trackingNumber: true,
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
  const byOrder = new Map<string, ScManifest['returnShipments']>();
  for (const s of m.returnShipments) byOrder.set(s.returnOrder.id, [...(byOrder.get(s.returnOrder.id) ?? []), s]);
  // Satu baris per barang. Data lama bisa punya beberapa kedatangan untuk barang yang sama: barangnya ditulis sekali.
  const groups = [
    ...m.returnOrders.flatMap((order) =>
      scGroups(order.returnItems, []).map((group) => ({ order, items: group.items, source: order, isReQc: false }))
    ),
    ...[...byOrder.values()].flatMap((list) =>
      scGroups(list[0].returnOrder.returnItems, list).map((group) => ({
        order: list[0].returnOrder,
        items: group.items,
        source: group.arrivals.at(-1)!,
        isReQc: isReQcOnly(group.arrivals),
      }))
    ),
  ];
  return groups
    .sort((a, b) => byRmaNumber(a.order, b.order))
    .flatMap(({ order, items, source, isReQc }) =>
      items
        .filter((i) => wasOnScRoute({ ...i, shipOutDecidedAt: i.dispositionActions.map((a) => a.executedAt) }, m.createdAt))
        .map((i, index) => {
          const qc = i.inspectionRecords.find((r) => r.inspectedAt <= m.createdAt);
          return {
            returnItemId: i.id,
            orderId: order.id,
            rmaNumber: order.rmaNumber,
            origin: originLabel(i),
            isReQc,
            sku: i.sku,
            productName: i.productName,
            ...countAt(i, m.createdAt),
            storage: qc?.qcCategoryLabel ?? null,
            notes: qc?.notes || qc?.physicalCondition || '',
            weightKg: source.weightKg,
            /** Berat dan catatan SC berlaku per paket, jadi hanya ditulis di baris pertamanya. */
            scNotes: index === 0 ? source.scNotes : null,
            isFirstOfPackage: index === 0,
            // Selisih yang sudah selesai berstatus RESOLVED, jadi tandanya tetap ada saat dicetak ulang.
            held: source.scValidationStatus === 'DISCREPANCY' || source.scValidationStatus === 'RESOLVED',
          };
        })
    );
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
      id: true,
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

type DiscrepancyOrder = Prisma.ReturnOrderGetPayload<{ select: typeof scDiscrepancySelect }>;

/** Barang yang ditahan, satu per baris. Data lama mencatat selisihnya di RMA, bukan di kedatangan. */
const discrepancyGroups = (order: DiscrepancyOrder) =>
  scGroups(order.returnItems, order.shipments).map((group) => ({
    group,
    source: group.arrivals[0] ?? order,
    giverIds: (group.arrivals.length > 0 ? group.arrivals : [order]).flatMap((r) => r.warehouseHandoverById ?? []),
  }));

/** Kolom serah terima di RMA mengikuti barang dari kedatangan pertama. Paket susulan hanya mencatat di kedatangannya sendiri. */
const mirrorsOnOrder = (items: { arrivalId: string | null }[]) => items.every((i) => !i.arrivalId);

/**
 * Sesuaikan status selisih setelah hasil QC sebuah barang diubah (Issue #69). Selisihnya selesai bila barangnya
 * beralih ke ship-out, dan dibuka lagi bila barangnya kembali ke jalur SC tanpa pernah diterima. Barang lain dari
 * RMA yang sama tidak ikut berubah. Hasil QC ulang hanya menyangkut putarannya sendiri (`reQcShipmentId`).
 */
export async function syncDiscrepancyAfterQcEdit(
  tx: Prisma.TransactionClient,
  orderId: string,
  returnItemId: string,
  userId: string,
  reQcShipmentId?: string
) {
  const order = await tx.returnOrder.findUniqueOrThrow({
    where: { id: orderId },
    select: { ...scOrderSelect, shipments: { select: scArrivalSelect } },
  });
  const arrivals = order.shipments.filter((s) => !reQcShipmentId || s.id === reQcShipmentId);
  const group = (order.shipments.length > 0 && arrivals.length === 0 ? [] : scGroups(order.returnItems, arrivals)).find((g) =>
    g.items.some((i) => i.id === returnItemId)
  );
  if (!group) return;

  const hasScItems = group.items.some(awaitsSc);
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

  const shipments = await tx.returnShipment.updateMany({ where: { id: { in: group.arrivals.map((a) => a.id) }, ...from }, data });
  const onOrder = mirrorsOnOrder(group.items)
    ? await tx.returnOrder.updateMany({
        where: { id: orderId, ...(shipments.count === 0 ? { ...from, shipments: { none: {} } } : {}) },
        data,
      })
    : { count: 0 };
  if (shipments.count + onOrder.count === 0) return;

  await tx.auditLog.create({
    data: {
      entityType: 'ReturnOrder',
      entityId: orderId,
      action: hasScItems ? 'SC_DISCREPANCY_REOPENED' : 'SC_DISCREPANCY_RESOLVED',
      previousState: { notes: order.scDiscrepancyNotes },
      newState: {
        returnItemId,
        note: hasScItems ? 'Action QC kembali ke jalur Stock Control' : 'Action QC diubah menjadi ship-out',
      },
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
        return scGroups(order.returnItems, arrivals).flatMap((group) => {
          const entry = toScEntry(order, group, null);
          const qc = group.items
            .filter(awaitsSc)
            .flatMap((i) => i.inspectionRecords)
            .sort((x, y) => y.inspectedAt.getTime() - x.inspectedAt.getTime())[0];
          if (!qc) return [];
          return [
            {
              ...entry,
              /** Kedatangan yang ikut diserahkan sekaligus. */
              arrivalCount: group.arrivals.length,
              /** Isian awal tanda satu box: box dari kurir, atau box di rak sebelum QC ulang. */
              arrivalBoxId: group.arrivals.findLast((a) => a.boxId)?.boxId ?? null,
              inspectedAt: qc.inspectedAt,
              inspectorName: qc.inspector.name,
            },
          ];
        });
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
   * Buat Manifest Serah Terima QC -> Stock Control beserta berat (kg) per barang bila ditimbang.
   */
  static async createScHandoverManifest(
    input: CreateScHandoverInput,
    handedOverById: string
  ) {
    const validated = createScHandoverSchema.parse(input);

    return await prisma.$transaction(async (tx) => {
      await lockOrdersOfItems(tx, validated.items.map((i) => i.returnItemId));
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

      const handed = new Map<string, { rmaNumber: string; itemIds: string[] }>();
      for (const item of validated.items) {
        const ord = await tx.returnOrder.findFirst({
          where: { returnItems: { some: { id: item.returnItemId } } },
          select: { ...scOrderSelect, warehouseHandoverAt: true, shipments: { select: scArrivalSelect } },
        });
        if (!ord) {
          throw new Error(`Barang (${item.returnItemId}) tidak ditemukan.`);
        }
        const unhanded = unhandedArrivals(ord);
        const hasArrivals = ord.shipments.length > 0;
        const group =
          (hasArrivals ? unhanded.length === 0 : ord.warehouseHandoverAt)
            ? undefined
            : scGroups(ord.returnItems, unhanded).find((g) => g.returnItemId === item.returnItemId);
        if (!group) {
          throw new Error(`RMA ${ord.rmaNumber} sudah diserahkan ke Stock Control atau belum punya hasil QC baru.`);
        }
        const { arrivals } = group;
        const { items, origin } = toScEntry(ord, group, null);
        handed.set(item.returnItemId, { rmaNumber: ord.rmaNumber, itemIds: items.map((i) => i.id) });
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
        if (mirrorsOnOrder(group.items)) await tx.returnOrder.update({ where: { id: ord.id }, data: handover });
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
              ...(origin ? { origin } : {}),
              ...(isReQcOnly(arrivals) ? { form: arrivals.map(qcFormName).join(', ') } : {}),
            },
            performedById: handedOverById,
          },
        });
      }

      // Paket susulan tidak mengubah tanda barang utamanya, yang masih satu box di rak.
      for (const box of validated.boxes) {
        const contents = box.map((id) => handed.get(id)!);
        const itemIds = contents.flatMap((c) => c.itemIds);
        const boxWith = contents.map((c) => c.rmaNumber).sort();
        const twice = boxWith.find((rma, i) => boxWith[i + 1] === rma);
        if (twice) throw new Error(sameRmaInBoxProblem(twice));
        await createBoxWithinTx(tx, itemIds);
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

  /** Manifest yang masih punya barang belum dicek SC. */
  static async getPendingChecklists(manifestId?: string) {
    return (await loadPendingChecklists(prisma, manifestId)).filter((m) => m.entries.length > 0);
  }

  /**
   * Selesaikan checklist satu manifest (Issue #67). Barang cocok diterima SC dan menunggu putaway;
   * barang selisih atau tidak dicentang ditahan di Discrepancy tanpa menahan yang lain.
   */
  static async completeChecklist(input: unknown, scUserId: string) {
    const { manifestId, entries, unlistedCodes, scNotes, picId } = completeChecklistSchema.parse(input);
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      const [manifest] = await loadPendingChecklists(tx, manifestId);
      if (!manifest || manifest.entries.length === 0) throw new Error(STALE_CHECKLIST);

      if (manifest.handedOverBy.id === scUserId) throw new Error(OWN_MANIFEST_MESSAGE);
      const picIn = await resolvePicWithinTx(tx, picId, scUserId, [manifest.handedOverBy.id]);

      const answers = new Map(entries.map((e) => [e.returnItemId, e]));
      const notes = new Map(scNotes.map((n) => [n.returnItemId, n.note]));
      const listed = new Set(manifest.entries.map((e) => e.returnItemId));
      if ([...entries, ...scNotes].some((e) => !listed.has(e.returnItemId))) throw new Error(STALE_CHECKLIST);

      const judged = manifest.entries.map((row) => {
        const outcome = judgeChecklistEntry(row.rmaNumber, row, answers.get(row.returnItemId));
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
          scNotes: notes.get(row.returnItemId) ?? null,
          scValidatedAt: now,
          scValidatedById: scUserId,
          ...(matched ? { warehouseReceivedAt: now, warehouseReceivedById: scUserId } : {}),
        };

        // Syarat di klausa update supaya manifest yang sama tidak diproses dua kali.
        const shipments = await tx.returnShipment.updateMany({
          where: { id: { in: row.arrivalIds }, warehouseHandoverManifestId: manifestId, ...awaitingScCheck },
          data,
        });
        const orders = row.onOrder
          ? await tx.returnOrder.updateMany({
              where: {
                id: row.orderId,
                ...(shipments.count === 0 ? { ...awaitingScCheck, shipments: { none: {} } } : {}),
              },
              data,
            })
          : { count: 0 };
        if (shipments.count + orders.count === 0) throw new Error(STALE_CHECKLIST);

        await tx.auditLog.create({
          data: {
            entityType: 'ReturnOrder',
            entityId: row.orderId,
            action: matched ? 'SC_VALIDATION_MATCHED' : 'SC_VALIDATION_DISCREPANCY',
            previousState: { quantity: row.quantity, physicalPcs: row.physicalPcs, weightKg: row.weightKg },
            newState: {
              manifestNumber: manifest.manifestNumber,
              returnItemId: row.returnItemId,
              ...(row.origin ? { origin: row.origin } : {}),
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
    const { returnItemId, countedQty, countedPcs, reweighedKg, note, picId } = resolveDiscrepancySchema.parse(input);
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      await lockOrdersOfItems(tx, [returnItemId]);
      const order = await tx.returnOrder.findFirst({
        where: { returnItems: { some: { id: returnItemId } } },
        select: scDiscrepancySelect,
      });
      if (!order) throw new Error(`Barang (${returnItemId}) tidak ditemukan.`);
      const held = discrepancyGroups(order).find((g) => g.group.returnItemId === returnItemId);
      if (!held) throw new Error(`RMA ${order.rmaNumber} sudah tidak berstatus selisih. Muat ulang halaman.`);
      const { group, source, giverIds } = held;
      if (giverIds.includes(scUserId)) throw new Error(OWN_MANIFEST_MESSAGE);
      const picIn = await resolvePicWithinTx(tx, picId, scUserId, giverIds);

      const { quantity: expectedQty, physicalPcs: expectedPcs, items, origin } = toScEntry(order, group, null);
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
        scDiscrepancyNotes: [source.scDiscrepancyNotes, `Penyelesaian: ${note}`].filter(Boolean).join(' '),
        scResolvedAt: now,
        scResolvedById: scUserId,
        warehouseReceivedAt: now,
        warehouseReceivedById: scUserId,
      };
      const shipments = await tx.returnShipment.updateMany({
        where: { id: { in: group.arrivals.map((a) => a.id) }, scValidationStatus: 'DISCREPANCY' },
        data,
      });
      const orders = mirrorsOnOrder(group.items)
        ? await tx.returnOrder.updateMany({
            where: { id: order.id, ...(shipments.count === 0 ? { scValidationStatus: 'DISCREPANCY' } : {}) },
            data,
          })
        : { count: 0 };
      if (shipments.count + orders.count === 0) throw new Error(`RMA ${order.rmaNumber} sudah tidak berstatus selisih. Muat ulang halaman.`);
      await enterStockControlWithinTx(tx, items, { picId: picIn, at: now });

      await tx.auditLog.create({
        data: {
          entityType: 'ReturnOrder',
          entityId: order.id,
          action: 'SC_DISCREPANCY_RESOLVED',
          previousState: { weightKg: effectiveWeightKg(source), notes: source.scDiscrepancyNotes },
          newState: {
            returnItemId,
            ...(origin ? { origin } : {}),
            actualQty: countedQty,
            actualPcs: countedPcs ?? null,
            weightKg: reweighedKg ?? effectiveWeightKg(source),
            note,
          },
          performedById: scUserId,
        },
      });

      return { rmaNumber: order.rmaNumber };
    });
  }

  /** Barang yang ditahan karena selisih dan belum diselesaikan. */
  static async getScDiscrepancies() {
    const orders = await prisma.returnOrder.findMany({
      where: {
        OR: [{ scValidationStatus: 'DISCREPANCY' }, { shipments: { some: { scValidationStatus: 'DISCREPANCY' } } }],
      },
      orderBy: { scValidatedAt: 'asc' },
      select: scDiscrepancySelect,
    });
    return orders.flatMap((order) =>
      discrepancyGroups(order).map(({ group, source, giverIds }) => ({
        handedOverByIds: giverIds,
        ...toScEntry(order, group, source.weightKg),
        reweighedKg: source.scActualWeightKg,
        discrepancyNotes: source.scDiscrepancyNotes,
        scNotes: source.scNotes,
        /** Sejak kapan ditahan. */
        heldAt: source.scValidatedAt,
      }))
    );
  }
}
