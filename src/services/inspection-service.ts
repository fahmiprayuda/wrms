import type { InspectionRecord, Prisma, ReturnItem, TradeType } from '@prisma/client';
import { lockOrders, lockOrdersOfItems } from '@/lib/row-lock';
import { completeItemDataSchema, itemCompletionBlock } from '@/lib/item-completion';
import {
  asksPackageContent,
  canInspect,
  createInspectionSchema,
  gradeFromChecks,
  packageContentProblem,
  systemQuantityOf,
} from '@/lib/qc-form';
import { MasterDataService } from '@/services/master-data-service';
import { canReceiveForQc } from '@/lib/qc-rejection';
import { arrivalAwbSelect, awbsOfItem } from '@/lib/shared-awb';
import { assertNotSharedAwb } from '@/services/shared-awb-guard';
import { BLOCKING_INVESTIGATION_STATUSES } from '@/services/investigation-service';
import { isPackageMissing, packageCaseStatus } from '@/lib/investigation';
import { closeFoundWithinTx, lockQcManifests } from '@/services/qc-rejection-service';
import { arrivalLabel, isReQcRound, itemOfForm, mainItemOf, qcFormName } from '@/lib/qc-form-name';
import { currentItemsFirst } from '@/lib/qc-result';
import { arrivalsOfRound } from '@/lib/re-qc-coverage';
import { sameStorageClaim, sameStorageProblem } from '@/lib/same-storage';
import { qtySelect } from '@/lib/units';
import { getQcEditLock, qcLockItemInclude, qcLockOrderSelect } from '@/services/qc-result-service';
import { loadStorageClaims } from '@/services/same-storage-service';
import { leaveBoxWithinTx } from '@/services/sc-box-service';
import { syncDiscrepancyAfterQcEdit } from '@/services/warehouse-handover-service';
import { prisma } from '@/lib/prisma';
import { RmaStatus, type ItemOwnership } from '@/types/domain';
import { RmaStateMachine, DispositionService } from '@/services/rma-service';
import type { DispositionResult } from '@/services/strategies/disposition-strategy';
import { releaseBinWithinTx } from '@/services/disposition-execution-service';
import { resolveShipOutDispositionFromQcAction } from '@/constants/rma';
import { isAwaitingScan, qcReceiveSchema, scannedCodeMatches, type QcReceiveInput } from '@/lib/qc-receive';
import {
  completeReQcInvestigationWithinTx,
  getActiveInvestigationWithinTx,
} from '@/services/investigation-service';

export interface InspectionSubmissionResult {
  inspectionRecord: InspectionRecord;
  dispositionRecommendation: DispositionResult;
  rmaNumber: string;
  itemSku: string;
  productName: string;
  autoExecutedToPacker: boolean;
}

/** Kasus yang dibuka untuk revisi hasil QC; padanan query dari `allowsReQc`. */
const AWAITING_REVISION = { status: 'OPEN', rootCause: 'QC_INPUT_ERROR' } satisfies Prisma.ItemInvestigationWhereInput;

/** Manifest untuk Manifest Receipt: yang belum selesai selalu ikut walaupun sudah lama, ditambah yang terbaru. */
const RECENT_MANIFESTS = 50;
const mergeById = <T extends { id: string }>(...lists: T[][]) => [...new Map(lists.flat().map((m) => [m.id, m])).values()];

const savingItemInclude = {
  ...qcLockItemInclude,
  inspectionRecords: { orderBy: { inspectedAt: 'desc' }, select: { shipmentId: true, systemQuantity: true } },
} satisfies Prisma.ReturnItemInclude;

type SavingItem = Prisma.ReturnItemGetPayload<{ include: typeof savingItemInclude }>;

/** Paket susulan mendapat barang sendiri saat hasil QC-nya pertama kali disimpan. Identitasnya mengikuti barang utama RMA (Issue #139). */
async function createArrivalItem(
  tx: Prisma.TransactionClient,
  main: ReturnItem,
  arrivalId: string,
  quantity: number
): Promise<SavingItem> {
  return await tx.returnItem.create({
    data: {
      returnOrderId: main.returnOrderId,
      arrivalId,
      sku: main.sku,
      productName: main.productName,
      quantity,
      tradeType: main.tradeType,
      ownershipType: main.ownershipType,
      merchantName: main.merchantName,
    },
    include: savingItemInclude,
  });
}

/** Tiket QC ulang selesai saat hasilnya pertama kali disimpan. Barangnya lanjut lewat SC atau Packer (Issue #113). */
async function closeReQcTicket(
  tx: Prisma.TransactionClient,
  ticket: { id: string; ticketNumber: string },
  returnItemId: string,
  userId: string,
  now: Date
) {
  await tx.rlInstruction.update({
    where: { id: ticket.id },
    data: { qcDoneAt: now, status: 'DONE', activeKey: null, closedById: userId, closedAt: now },
  });
  await tx.auditLog.create({
    data: {
      entityType: 'ReturnItem',
      entityId: returnItemId,
      action: 'RL_INSTRUCTION_DONE',
      newState: { ticketNumber: ticket.ticketNumber },
      performedById: userId,
    },
  });
}

export class InspectionService {
  /**
   * Catat hasil inspeksi QC & grading barang dengan jaminan ACID Transaction (ADR-003)
   * Mengintegrasikan Strategy Pattern (ADR-001) untuk rekomendasi disposisi otomatis
   * dan State Machine (ADR-002) untuk transisi status RMA yang aman.
   */
  static async recordInspection(
    input: unknown,
    inspectorId: string
  ): Promise<InspectionSubmissionResult> {
    const validated = createInspectionSchema.parse(input);
    const { checks, destination } = validated;

    return await prisma.$transaction(async (tx) => {
      // Kunci RMA supaya hasil QC tidak berubah bersamaan dengan serah terima ke SC atau Packer.
      await lockOrdersOfItems(tx, [validated.returnItemId]);

      // 1. Ambil data item dan order induk
      const found = await tx.returnItem.findUnique({
        where: { id: validated.returnItemId },
        select: {
          returnOrder: {
            include: {
              shipments: qcLockOrderSelect.shipments,
              returnItems: { orderBy: { createdAt: 'asc' }, include: savingItemInclude },
            },
          },
        },
      });

      if (!found) {
        throw new Error(`Barang retur dengan ID "${validated.returnItemId}" tidak ditemukan.`);
      }

      const order = found.returnOrder;
      // Barang yang dibuka petugas di depan, sama dengan urutan di halaman formnya.
      const shown = order.returnItems.find((i) => i.id === validated.returnItemId)!;
      const items = [shown, ...currentItemsFirst(order.returnItems).filter((i) => i !== shown)];

      const shipment = order.shipments.find((s) => s.id === validated.shipmentId);
      const isReQcForm = isReQcRound(shipment);
      if (!shipment && order.shipments.some(isReQcRound)) {
        throw new Error(`${order.rmaNumber} punya beberapa form QC. Pilih form yang mau disimpan.`);
      }
      // Paket susulan yang belum dinilai belum punya barang; barisnya dibuat di langkah 4.
      const existing = shipment ? itemOfForm(items, shipment) : shown;
      if (existing && existing !== shown) {
        throw new Error(
          isReQcForm
            ? `${qcFormName(shipment)} bukan untuk barang ${shown.sku}.`
            : `${qcFormName(shipment)} ${order.rmaNumber} sudah pernah disimpan. Muat ulang halaman.`
        );
      }

      const lock = getQcEditLock(existing, order, validated.shipmentId);
      if (lock) throw new Error(`Hasil QC ${order.rmaNumber} (${shown.sku}) terkunci. ${lock}`);

      const received = shipment ? shipment.qcReceivedAt : order.qcReceivedAt;
      // Data lama yang sudah pernah dinilai bisa tidak punya catatan penerimaan.
      if (!received && !existing?.inspectionRecords.length) {
        throw new Error(`Paket ${order.rmaNumber} belum di-scan terima QC, jadi belum bisa dinilai.`);
      }

      const asksContent = asksPackageContent(existing, shipment);
      const contentProblem = packageContentProblem(asksContent, validated.packageContent);
      if (contentProblem) throw new Error(contentProblem);
      const packageContent = (asksContent && validated.packageContent) || null;

      // Hasil QC ulang berlaku juga untuk barang yang disatukan, jadi daftarnya harus sama dengan yang dilihat petugas.
      const included = shipment ? arrivalsOfRound(shipment, order.shipments) : [];
      const isFirstReQcResult = isReQcForm && !shipment?.rlInstruction?.qcDoneAt;
      if (isFirstReQcResult) {
        const seen = new Set(validated.includedArrivalIds);
        if (included.length !== seen.size || included.some((s) => !seen.has(s.id))) {
          throw new Error(`Daftar barang ${order.rmaNumber} yang disatukan berubah sejak form dibuka. Muat ulang halaman, lalu hitung lagi qty totalnya.`);
        }
      }
      const mergedItems = isFirstReQcResult ? included.flatMap((s) => itemOfForm(items, s) ?? []) : [];

      // Label dibaca dari konfigurasi supaya hasil QC tidak bisa memuat pilihan yang tidak ada.
      const isStorage = destination.type === 'STORAGE';
      const option = await tx.qcConfigOption.findFirst({
        where: {
          optionType: isStorage ? 'CATEGORY' : 'ACTION',
          code: isStorage ? destination.categoryCode : destination.actionCode,
          isActive: true,
        },
      });
      if (!option) throw new Error('Tujuan barang yang dipilih tidak aktif di QC Configuration. Muat ulang halaman.');
      const sameStorage =
        isStorage &&
        sameStorageClaim((await loadStorageClaims(tx, [order.id])).get(order.id) ?? [], option.defaultBinType, {
          itemIds: [existing?.id, ...mergedItems.map((i) => i.id)],
          arrivalId: existing ? existing.arrivalId : (shipment?.id ?? null),
        });
      if (sameStorage) throw new Error(sameStorageProblem(order.rmaNumber, sameStorage));
      const target = {
        qcCategoryCode: isStorage ? option.code : null,
        qcCategoryLabel: isStorage ? option.label : null,
        qcActionCode: isStorage ? null : option.code,
        qcActionLabel: isStorage ? null : option.label,
      };

      const main = mainItemOf(items)!;
      const systemQuantity = existing ? systemQuantityOf(existing, existing.inspectionRecords) : null;
      const pcs = { pcsPerQty: validated.pcsPerQty, physicalPcs: validated.physicalPcs };
      const grade = gradeFromChecks(checks, systemQuantity, pcs);

      const activeInvestigation = existing && (await getActiveInvestigationWithinTx(tx, existing.id));

      // 2. Transisi status RMA via State Machine
      const isReQc = isReQcForm || order.needsReQc;
      const nextOrderStatus = RmaStateMachine.statusAfterInspection(order.status as RmaStatus, {
        isReQc,
        hasArrival: Boolean(validated.shipmentId),
        underInvestigation: Boolean(activeInvestigation),
      });

      // 3. Tentukan rekomendasi disposisi dengan Strategy Pattern (ADR-001).
      // Strategy hanya REKOMENDASI (grade + kepemilikan). Penentu jalurnya adalah tujuan
      // barang yang dipilih inspector.
      const strategyRecommendation = DispositionService.determine(
        (existing ?? main).ownershipType as ItemOwnership,
        grade
      );
      const shipOutAction = resolveShipOutDispositionFromQcAction(target.qcActionCode);
      let disposition: DispositionResult = strategyRecommendation;

      // 4. Buat record inspeksi baru (terkait dengan shipmentId & snapshot kategori/action)
      const item = existing ?? (await createArrivalItem(tx, main, shipment!.id, checks.physicalQuantity));
      const inspectionRecord = await tx.inspectionRecord.create({
        data: {
          returnItemId: item.id,
          shipmentId: validated.shipmentId || null,
          inspectorId,
          grade,
          ...target,
          ...checks,
          ...pcs,
          packageContent,
          expiryDate: validated.expiryDate,
          serialNumbers: validated.serialNumbers,
          systemQuantity,
          physicalCondition: validated.notes,
          photoUrls: validated.photoUrls,
        },
      });

      // 5. Update data item. Qty fisik menjadi acuan SC, bin, dan Packer (Issue #89). Isi (pcs) hanya ditampilkan.
      await tx.returnItem.update({
        where: { id: item.id },
        data: {
          currentGrade: grade,
          conditionNotes: validated.notes,
          quantity: checks.physicalQuantity,
          ...pcs,
          packageContent,
        },
      });
      const quantityChange = checks.physicalQuantity - item.quantity;
      if (item.currentBinId && quantityChange > 0) {
        await tx.inventoryBin.update({
          where: { id: item.currentBinId },
          data: { currentOccupancy: { increment: quantityChange } },
        });
      } else if (item.currentBinId && quantityChange < 0) {
        await releaseBinWithinTx(tx, item.currentBinId, -quantityChange);
      }

      // 6. Update status order induk. Penanda needsReQc milik barang yang datang kembali, bukan QC ulang dari RL
      // atau paket susulan yang dinilai lebih dulu.
      const judgedIds = new Set([item.id, ...mergedItems.map((i) => i.id)]);
      const comebackWaiting = items.some((i) => i.previousItemId && !i.currentGrade && !judgedIds.has(i.id));
      const clearsReQc = !comebackWaiting && (!isReQcForm || mergedItems.some((i) => i.previousItemId));
      await tx.returnOrder.update({
        where: { id: order.id },
        data: {
          status: nextOrderStatus,
          ...(clearsReQc ? { needsReQc: false, reQcReason: null } : {}),
        },
      });

      if (order.status === RmaStatus.SETTLED) {
        await tx.auditLog.create({
          data: {
            entityType: 'ReturnOrder',
            entityId: order.id,
            action: 'STATUS_CHANGE',
            previousState: { rmaStatus: order.status },
            newState: { rmaStatus: nextOrderStatus, reason: isReQc ? 'Hasil QC ulang' : 'Hasil QC kedatangan baru' },
            performedById: inspectorId,
          },
        });
      }

      if (isFirstReQcResult && shipment?.rlInstruction) {
        const now = new Date();
        await closeReQcTicket(tx, shipment.rlInstruction, item.id, inspectorId, now);
        // Barang yang disatukan tidak lagi berdiri sendiri: qty-nya sudah termasuk di hasil ini (Issue #139).
        for (const arrival of included) {
          const merged = itemOfForm(items, arrival);
          if (!merged) continue;
          if (isReQcRound(arrival) && arrival.rlInstruction) await closeReQcTicket(tx, arrival.rlInstruction, merged.id, inspectorId, now);
          // Barang yang dulu disatukan dengannya ikut pindah, supaya AWB-nya tetap dikenali.
          await tx.returnItem.updateMany({ where: { OR: [{ id: merged.id }, { mergedIntoId: merged.id }] }, data: { mergedIntoId: item.id } });
          await tx.auditLog.create({
            data: {
              entityType: 'ReturnItem',
              entityId: merged.id,
              action: 'ITEM_MERGED',
              previousState: { quantity: merged.quantity, grade: merged.currentGrade },
              newState: { mergedIntoId: item.id, form: qcFormName(shipment), ticketNumber: shipment.rlInstruction.ticketNumber },
              performedById: inspectorId,
            },
          });
        }
      }

      // 6b. Keputusan SHIP-OUT diambil di QC (Return to MP / Return to Customer).
      // Di titik ini kita HANYA mencatat keputusan & menandai barang menunggu serah terima
      // QC -> Packer (PENDING_PACKING). Barang TIDAK dianggap sudah ada di Packer sampai ada
      // manifest serah terima DAN Packer memvalidasi penerimaan fisiknya. Alokasi bin staging
      // outbound juga baru terjadi saat Packer menerima fisik (lihat PackerService).
      let autoExecutedToPacker = false;

      if (shipOutAction) {
        const lastAction = await tx.dispositionAction.findFirst({
          where: { returnItemId: item.id },
          orderBy: { executedAt: 'desc' },
        });

        if (item.packingStatus === 'NOT_APPLICABLE' || lastAction?.actionType !== shipOutAction) {
          await tx.dispositionAction.create({
            data: {
              returnItemId: item.id,
              actionType: shipOutAction,
              performedById: inspectorId,
              destinationBinId: null,
              merchantDispatchTrackingNumber: null,
              notes:
                `Keputusan QC (${option.label}): ship-out. ` +
                'Menunggu serah terima fisik QC → Packer.',
            },
          });
        }

        if (item.packingStatus === 'NOT_APPLICABLE') {
          await tx.returnItem.update({
            where: { id: item.id },
            data: { packingStatus: 'PENDING_PACKING' },
          });
          // Barang ship-out diserahkan ke Packer, jadi tidak lagi satu box dengan yang disimpan (Issue #123).
          await leaveBoxWithinTx(tx, [item.id]);
        }

        disposition = {
          actionType: shipOutAction,
          targetBinType: 'OUTBOUND_STAGING',
          requiresMerchantNotification: item.ownershipType !== 'FIRST_PARTY',
          notes:
            `Keputusan QC: ${option.label}. ` +
            'Masuk antrean serah terima QC → Packer (tidak melalui Stock Control).',
        };
        autoExecutedToPacker = true;
      } else if (item.packingStatus !== 'NOT_APPLICABLE') {
        // Keputusan berubah dari ship-out ke non-ship-out SEBELUM diserahkan ke Packer
        // (guard di atas sudah memblok kalau sudah masuk manifest). Kembalikan ke jalur SC.
        await tx.returnItem.update({
          where: { id: item.id },
          data: { packingStatus: 'NOT_APPLICABLE' },
        });
        await tx.auditLog.create({
          data: {
            entityType: 'ReturnItem',
            entityId: item.id,
            action: 'SHIP_OUT_DECISION_REVOKED',
            previousState: { packingStatus: item.packingStatus },
            newState: {
              packingStatus: 'NOT_APPLICABLE',
              qcCategoryCode: target.qcCategoryCode,
            },
            performedById: inspectorId,
          },
        });
      }

      // 6c. Re-QC kasus 2 selesai -> tutup investigasi (RESOLVED).
      if (activeInvestigation) {
        await completeReQcInvestigationWithinTx(
          tx,
          activeInvestigation.id,
          { status: activeInvestigation.status, rootCause: activeInvestigation.rootCause },
          inspectorId,
          { qcActionCode: target.qcActionCode, shipOut: Boolean(shipOutAction) }
        );
      }

      // 6d. Jalur barang bisa berubah, jadi status selisih SC ikut disesuaikan.
      await syncDiscrepancyAfterQcEdit(tx, order.id, item.id, inspectorId, isReQcForm ? shipment?.id : undefined);

      // 7. Catat Audit Log (Immutable Audit Trail)
      await tx.auditLog.create({
        data: {
          entityType: 'ReturnItem',
          entityId: item.id,
          action: isReQc ? 'QC_REINSPECTION_COMPLETED' : 'QC_INSPECTION_COMPLETED',
          previousState: {
            grade: item.currentGrade,
            quantity: item.quantity,
            pcsPerQty: item.pcsPerQty,
            physicalPcs: item.physicalPcs,
            rmaStatus: order.status,
          },
          newState: {
            grade,
            quantity: checks.physicalQuantity,
            ...pcs,
            systemQuantity,
            ...(packageContent ? { packageContent } : {}),
            ...target,
            form: qcFormName(shipment),
            ...(included.length > 0 ? { includedArrivals: included.map(arrivalLabel) } : {}),
            rmaStatus: nextOrderStatus,
            shipOut: autoExecutedToPacker,
            dispositionRecommendation: {
              actionType: disposition.actionType,
              targetBinType: disposition.targetBinType,
              requiresMerchantNotification: disposition.requiresMerchantNotification,
              notes: disposition.notes,
            },
          },
          performedById: inspectorId,
        },
      });

      return {
        inspectionRecord,
        dispositionRecommendation: disposition,
        rmaNumber: order.rmaNumber,
        itemSku: item.sku,
        productName: item.productName,
        autoExecutedToPacker,
      };
    });
  }

  /**
   * Lengkapi data barang RMA yang diterima tanpa Master Data (Issue #81).
   * RMA dikunci supaya dua petugas tidak membuat barang dobel.
   */
  static async completeItemData(input: unknown, userId: string, role: string | null | undefined) {
    if (!canInspect(role)) throw new Error('Hanya QC, Warehouse Lead, atau Super Admin yang bisa melengkapi data barang.');
    const { returnOrderId, tradeType, items } = completeItemDataSchema.parse(input);

    return await prisma.$transaction(async (tx) => {
      await lockOrders(tx, [returnOrderId]);
      const order = await tx.returnOrder.findUnique({
        where: { id: returnOrderId },
        include: { _count: { select: { returnItems: true } }, shipments: qcLockOrderSelect.shipments },
      });
      if (!order) throw new Error('RMA tidak ditemukan.');
      const master = await MasterDataService.lookupByRma(order.rmaNumber, tx);
      const blocked = itemCompletionBlock({
        ...order,
        itemCount: order._count.returnItems,
        masterSkuCount: master?.returnItems.length,
        packageCase: packageCaseStatus(null, order.shipments),
      });
      if (blocked) throw new Error(blocked);

      await tx.returnItem.createMany({ data: items.map((item) => ({ ...item, returnOrderId })) });
      await tx.returnOrder.update({
        where: { id: returnOrderId },
        data: {
          tradeType,
          orderItemId: order.orderItemId || master?.orderItemId || null,
          notes: order.notes || master?.notes || '',
        },
      });
      await tx.auditLog.create({
        data: {
          entityType: 'ReturnOrder',
          entityId: returnOrderId,
          action: 'ITEM_DATA_COMPLETED',
          previousState: { tradeType: order.tradeType, items: [] },
          newState: { tradeType, items, fromMasterData: Boolean(master) },
          performedById: userId,
        },
      });
      return { rmaNumber: order.rmaNumber };
    });
  }

  /**
   * Ambil antrean barang retur yang siap atau sedang diinspeksi QC
   */
  static async getInspectionQueue(params?: {
    search?: string;
    tradeType?: string;
    status?: string;
  }) {
    const where: Prisma.ReturnOrderWhereInput = {
      status: {
        in: [
          RmaStatus.UNBOXED,
          RmaStatus.UNDER_INSPECTION,
          RmaStatus.GRADED,
          RmaStatus.DISPOSITION_PENDING,
          RmaStatus.SETTLED,
        ],
      },
    };

    const received: Prisma.ReturnOrderWhereInput = {
      OR: [
        { shipments: { some: { qcReceivedAt: { not: null } } } },
        { shipments: { none: {} }, qcReceivedAt: { not: null } },
      ],
    };
    // Yang sudah selesai dilihat di QC Result (Issue #69).
    const unfinished: Prisma.ReturnOrderWhereInput = {
      OR: [
        { needsReQc: true },
        {
          shipments: {
            some: {
              // Yang sudah disatukan lewat QC ulang tidak diisi lagi (Issue #139).
              OR: [{ mergeTicketId: null }, { mergeTicket: { qcDoneAt: null } }],
              qcReceivedAt: { not: null },
              inspectionRecords: { none: {} },
              investigations: { none: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } } },
            },
          },
        },
        { shipments: { none: {} }, returnItems: { some: { inspectionRecords: { none: {} } } } },
      ],
    };
    const andConditions: Prisma.ReturnOrderWhereInput[] = [
      { OR: [{ AND: [received, unfinished] }, { returnItems: { some: { investigations: { some: AWAITING_REVISION } } } }] },
    ];

    if (params?.search) {
      const q = params.search.trim();
      andConditions.push({
        OR: [
          { rmaNumber: { contains: q, mode: 'insensitive' } },
          { trackingNumber: { contains: q, mode: 'insensitive' } },
          { returnItems: { some: { productName: { contains: q, mode: 'insensitive' } } } },
          { returnItems: { some: { sku: { contains: q, mode: 'insensitive' } } } },
        ],
      });
    }

    where.AND = andConditions;

    if (params?.tradeType && params.tradeType !== 'ALL') {
      where.tradeType = params.tradeType as TradeType;
    }

    if (params?.status && params.status !== 'ALL') {
      where.status = params.status as RmaStatus;
    }

    const orders = await prisma.returnOrder.findMany({
      where,
      orderBy: [
        { isHandoverComplete: 'desc' },
        { createdAt: 'desc' },
      ],
      include: {
        returnItems: {
          orderBy: { createdAt: 'asc' },
          include: {
            inspectionRecords: {
              orderBy: { inspectedAt: 'desc' },
              include: {
                inspector: {
                  select: { name: true, email: true },
                },
              },
            },
            currentBin: true,
            ...qcLockItemInclude,
          },
        },
        handoverManifest: true,
        qcHandoverManifest: {
          select: {
            manifestNumber: true,
          },
        },
        qcReceivedBy: {
          select: { name: true, email: true },
        },
        shipments: {
          orderBy: qcLockOrderSelect.shipments.orderBy,
          include: {
            handoverManifest: { select: { manifestNumber: true } },
            investigations: qcLockOrderSelect.shipments.select.investigations,
            mergeTicket: qcLockOrderSelect.shipments.select.mergeTicket,
            rlInstruction: qcLockOrderSelect.shipments.select.rlInstruction,
            _count: qcLockOrderSelect.shipments.select._count,
            qcHandoverManifest: {
              select: {
                manifestNumber: true,
                completedAt: true,
              },
            },
            qcReceivedBy: {
              select: { name: true, email: true },
            },
            inspectionRecords: {
              orderBy: { inspectedAt: 'desc' },
              include: {
                inspector: {
                  select: { name: true, email: true },
                },
              },
            },
          },
        },
      },
    });

    return orders.flatMap((order) => {
      const returnItems = currentItemsFirst(order.returnItems);
      // Paket yang sedang dicari atau hilang ada di tab Investigasi (Issue #85).
      const shipments = order.shipments.filter(
        (s) => !isPackageMissing(isReQcRound(s) ? { investigations: itemOfForm(returnItems, s)?.investigations } : s)
      );
      if (order.shipments.length > 0 && shipments.length === 0) return [];
      return {
        ...order,
        returnItems,
        shipments,
        /** Kedatangan lama yang hasil QC-nya terkunci, jadi tidak ikut QC ulang. */
        lockedShipmentIds: order.shipments
          .filter((s) => getQcEditLock(itemOfForm(returnItems, s), order, s.id))
          .map((s) => s.id),
      };
    });
  }

  /**
   * Cari detail RMA spesifik untuk meja QC (fast scan atau direct click)
   */
  static async getRmaDetail(rmaOrTracking: string) {
    const clean = rmaOrTracking.trim();
    if (!clean) return null;

    const order = await prisma.returnOrder.findFirst({
      where: {
        OR: [
          { rmaNumber: { equals: clean, mode: 'insensitive' } },
          { trackingNumber: { equals: clean, mode: 'insensitive' } },
        ],
      },
      include: {
        returnItems: {
          orderBy: { createdAt: 'asc' },
          include: {
            inspectionRecords: {
              orderBy: { inspectedAt: 'desc' },
              include: {
                inspector: {
                  select: { name: true, email: true },
                },
              },
            },
            currentBin: true,
            ...qcLockItemInclude,
          },
        },
        handoverManifest: true,
        qcHandoverManifest: {
          select: {
            manifestNumber: true,
            handedOverBy: { select: { name: true } },
          },
        },
        shipments: {
          orderBy: qcLockOrderSelect.shipments.orderBy,
          include: {
            handoverManifest: { select: { manifestNumber: true } },
            investigations: qcLockOrderSelect.shipments.select.investigations,
            mergeTicket: qcLockOrderSelect.shipments.select.mergeTicket,
            rlInstruction: qcLockOrderSelect.shipments.select.rlInstruction,
            _count: qcLockOrderSelect.shipments.select._count,
            qcHandoverManifest: { select: { manifestNumber: true, completedAt: true } },
          },
        },
        receivedBy: {
          select: { name: true, email: true },
        },
      },
    });
    return order && { ...order, returnItems: currentItemsFirst(order.returnItems) };
  }

  /**
   * Ambil daftar manifest serah terima dari Admin Inbound ke Tim QC
   * untuk proses validasi / cross-check penerimaan barang oleh petugas QC.
   * `openOnly` hanya mengambil yang serah terimanya belum ditutup.
   */
  static async getIncomingQcManifests({ openOnly = false } = {}) {
    const include = {
        handedOverBy: {
          select: { id: true, name: true, email: true },
        },
        completedBy: { select: { name: true } },
        returnShipments: {
          orderBy: { shipmentSeq: 'asc' },
          include: {
            qcReceivedBy: {
              select: { id: true, name: true, email: true },
            },
            returnOrder: {
              include: {
                returnItems: {
                  orderBy: { createdAt: 'asc' },
                  select: {
                    id: true,
                    arrivalId: true,
                    inspectionRecords: { select: { shipmentId: true } },
                    sku: true,
                    productName: true,
                    ...qtySelect,
                  },
                },
              },
            },
          },
        },
        returnOrders: {
          where: { shipments: { none: {} } },
          include: {
            qcReceivedBy: {
              select: { id: true, name: true, email: true },
            },
            returnItems: {
              orderBy: { createdAt: 'asc' },
              select: {
                id: true,
                arrivalId: true,
                sku: true,
                productName: true,
                ...qtySelect,
              },
            },
          },
        },
    } satisfies Prisma.QcHandoverManifestInclude;
    const [open, recent] = await Promise.all([
      prisma.qcHandoverManifest.findMany({ where: { completedAt: null }, include }),
      openOnly ? [] : prisma.qcHandoverManifest.findMany({ orderBy: { createdAt: 'desc' }, take: RECENT_MANIFESTS, include }),
    ]);
    return mergeById(open, recent);
  }

  /**
   * Surat jalan QC ulang dari Stock Control, dalam bentuk yang sama dengan manifest dari Inbound (Issue #113).
   * `openOnly` hanya mengambil yang masih menunggu di-scan.
   */
  static async getIncomingReQcManifests({ openOnly = false } = {}) {
    const include = {
      handedOverBy: { select: { id: true, name: true } },
      receivedBy: { select: { id: true, name: true } },
      sentTickets: {
        orderBy: { ticketNumber: 'asc' },
        include: {
          returnItem: {
            select: {
              id: true,
              arrivalId: true,
              sku: true,
              productName: true,
              ...qtySelect,
              investigations: { where: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } }, select: { id: true } },
            },
          },
          reQcShipment: {
            include: {
              qcReceivedBy: { select: { id: true, name: true } },
              returnOrder: { include: { shipments: { select: arrivalAwbSelect } } },
            },
          },
        },
      },
    } satisfies Prisma.ReQcManifestInclude;
    const toQc = { direction: 'SC_TO_QC' } as const;
    const [waiting, recent] = await Promise.all([
      prisma.reQcManifest.findMany({
        where: { ...toQc, sentTickets: { some: { activeKey: { not: null }, reQcShipment: { qcReceivedAt: null } } } },
        include,
      }),
      openOnly ? [] : prisma.reQcManifest.findMany({ where: toQc, orderBy: { createdAt: 'desc' }, take: RECENT_MANIFESTS, include }),
    ]);

    return mergeById(waiting, recent).map((m) => {
      const returnShipments = m.sentTickets.flatMap(({ reQcShipment: round, returnItem: item }) =>
        round
          ? [
              {
                ...round,
                rlInstruction: { returnItemId: item.id },
                missing: !round.qcReceivedAt && item.investigations.length > 0,
                awbs: awbsOfItem({ ...item, returnOrder: round.returnOrder }),
                returnOrder: { ...round.returnOrder, returnItems: [item] },
              },
            ]
          : []
      );
      const waitingScan = returnShipments.some(isAwaitingScan);
      return {
        id: m.id,
        reQc: true,
        manifestNumber: m.manifestNumber,
        totalKoli: 0,
        totalPackages: returnShipments.length,
        createdAt: m.createdAt,
        handedOverBy: m.handedOverBy,
        receivedByQcId: m.receivedBy.id,
        receivedByQcName: m.receivedBy.name,
        completedAt: waitingScan ? null : m.updatedAt,
        completedBy: null,
        notes: m.notes,
        returnShipments,
        returnOrders: [],
      };
    });
  }

  /**
   * Validasi & terima parsial item/kedatangan dalam manifest QC oleh petugas QC.
   * Penerimaan WAJIB lewat scan (kode harus cocok dengan RMA/AWB). Fallback MANUAL hanya
   * untuk barcode rusak, dengan alasan wajib, dan ditandai sebagai MANUAL (Issue #36).
   */
  static async receiveQcManifestItems(
    input: QcReceiveInput,
    receivedById: string,
    role: string | null | undefined
  ) {
    if (!canReceiveForQc(role)) throw new Error('Hanya petugas QC, Warehouse Lead, atau Super Admin yang bisa menerima paket dari Inbound.');
    const validated = qcReceiveSchema.parse(input);
    const shipmentIds = Array.from(new Set(validated.shipmentIds || [])).filter(Boolean);
    const orderIds = Array.from(new Set(validated.orderIds || [])).filter(Boolean);
    const method = validated.method;
    const scannedCode = validated.scannedCode || null;
    const manualReason = method === 'MANUAL' ? validated.manualReason || null : null;

    return await prisma.$transaction(async (tx) => {
      let receivedCount = 0;

      const [targetShipments, targetOrders] = await Promise.all([
        tx.returnShipment.findMany({ where: { id: { in: shipmentIds } }, select: { returnOrderId: true, qcHandoverManifestId: true } }),
        tx.returnOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, qcHandoverManifestId: true } }),
      ]);
      const targetIds = [...targetShipments.map((s) => s.returnOrderId), ...targetOrders.map((o) => o.id)];
      await lockQcManifests(tx, [...targetShipments, ...targetOrders].flatMap((t) => t.qcHandoverManifestId ?? []));
      if (targetIds.length > 0) await lockOrders(tx, targetIds);
      // Diambil setelah kunci didapat: susulan yang di-scan setelah hasil QC ulang disimpan harus tercatat lebih baru.
      const now = new Date();

      if (shipmentIds.length > 0) {
        const shipments = await tx.returnShipment.findMany({
          where: { id: { in: shipmentIds } },
          include: {
            returnOrder: { include: { shipments: { select: arrivalAwbSelect } } },
            rlInstruction: { select: { returnItemId: true, returnItem: { select: { id: true, arrivalId: true } } } },
          },
        });

        if (shipments.length === 0) {
          throw new Error('Data kedatangan paket tidak ditemukan.');
        }

        for (const sh of shipments) {
          const isReQc = isReQcRound(sh);
          const label = `${sh.returnOrder.rmaNumber} (${isReQc ? arrivalLabel(sh) : `#${sh.shipmentSeq}`})`;
          if (!sh.qcHandoverAt) {
            throw new Error(`Paket ${label} belum diserahkan oleh Admin Inbound.`);
          }
          if (sh.qcReceivedAt) {
            throw new Error(`Paket ${label} sudah divalidasi & diterima QC sebelumnya.`);
          }
          if (isReQc && sh.rlInstruction) {
            const searched = await tx.itemInvestigation.findFirst({
              where: { returnItemId: sh.rlInstruction.returnItemId, status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } },
            });
            if (searched) throw new Error(`${label} dilaporkan tidak ditemukan. Scan barangnya di kolom scan QC untuk menutup kasusnya.`);
          }
          if (
            method === 'SCAN' &&
            !(isReQc && sh.rlInstruction
              ? awbsOfItem({ ...sh.rlInstruction.returnItem, returnOrder: sh.returnOrder })
              : [sh.trackingNumber]
            ).some((trackingNumber) =>
              scannedCodeMatches(scannedCode as string, { rmaNumber: sh.returnOrder.rmaNumber, trackingNumber })
            )
          ) {
            throw new Error(`Kode scan "${scannedCode}" tidak cocok dengan RMA/resi paket ${label}.`);
          }
          if (method === 'SCAN') await assertNotSharedAwb(tx, scannedCode as string, sh.returnOrder.rmaNumber);

          await tx.returnShipment.update({
            where: { id: sh.id },
            data: {
              qcReceivedAt: now,
              qcReceivedById: receivedById,
              qcReceiveMethod: method,
              qcReceiveManualReason: manualReason,
            },
          });

          if (!isReQc && !sh.returnOrder.qcReceivedAt) {
            await tx.returnOrder.update({
              where: { id: sh.returnOrderId },
              data: {
                qcReceivedAt: now,
                qcReceivedById: receivedById,
                qcReceiveMethod: method,
                qcReceiveManualReason: manualReason,
              },
            });
          }

          await closeFoundWithinTx(tx, sh, receivedById);

          await tx.auditLog.create({
            data: {
              entityType: 'ReturnShipment',
              entityId: sh.id,
              action: 'QC_MANIFEST_RECEIVED',
              previousState: { qcReceivedAt: null },
              newState: {
                rmaNumber: sh.returnOrder.rmaNumber,
                shipmentSeq: sh.shipmentSeq,
                ...(isReQc ? { reQcSeq: sh.reQcSeq } : {}),
                qcReceivedAt: now.toISOString(),
                qcReceivedById: receivedById,
                receiveMethod: method,
                scannedCode,
                manualReason,
              },
              performedById: receivedById,
            },
          });

          receivedCount += 1;
        }
      }

      if (orderIds.length > 0) {
        const orders = await tx.returnOrder.findMany({
          where: { id: { in: orderIds } },
        });

        if (orders.length === 0) {
          throw new Error('Data RMA tidak ditemukan.');
        }

        for (const ord of orders) {
          if (!ord.qcHandoverAt) {
            throw new Error(`RMA ${ord.rmaNumber} belum diserahkan oleh Admin Inbound.`);
          }
          if (ord.qcReceivedAt) {
            throw new Error(`RMA ${ord.rmaNumber} sudah divalidasi & diterima QC sebelumnya.`);
          }
          if (
            method === 'SCAN' &&
            !scannedCodeMatches(scannedCode as string, {
              rmaNumber: ord.rmaNumber,
              trackingNumber: ord.trackingNumber,
            })
          ) {
            throw new Error(`Kode scan "${scannedCode}" tidak cocok dengan RMA/resi ${ord.rmaNumber}.`);
          }
          if (method === 'SCAN') await assertNotSharedAwb(tx, scannedCode as string, ord.rmaNumber);

          await tx.returnOrder.update({
            where: { id: ord.id },
            data: {
              qcReceivedAt: now,
              qcReceivedById: receivedById,
              qcReceiveMethod: method,
              qcReceiveManualReason: manualReason,
            },
          });

          await tx.auditLog.create({
            data: {
              entityType: 'ReturnOrder',
              entityId: ord.id,
              action: 'QC_MANIFEST_RECEIVED',
              previousState: { qcReceivedAt: null },
              newState: {
                rmaNumber: ord.rmaNumber,
                qcReceivedAt: now.toISOString(),
                qcReceivedById: receivedById,
                receiveMethod: method,
                scannedCode,
                manualReason,
              },
              performedById: receivedById,
            },
          });

          receivedCount += 1;
        }
      }

      return {
        receivedCount,
        receivedAt: now.toISOString(),
      };
    });
  }
}
