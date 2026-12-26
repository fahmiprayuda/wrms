import type { InspectionRecord, Prisma, TradeType } from '@prisma/client';
import { lockOrders, lockOrdersOfItems } from '@/lib/row-lock';
import { completeItemDataSchema, itemCompletionBlock } from '@/lib/item-completion';
import { canInspect, createInspectionSchema, gradeFromChecks, systemQuantityOf } from '@/lib/qc-form';
import { MasterDataService } from '@/services/master-data-service';
import { canReceiveForQc } from '@/lib/qc-rejection';
import { assertNotSharedAwb } from '@/services/shared-awb-guard';
import { BLOCKING_INVESTIGATION_STATUSES } from '@/services/investigation-service';
import { isPackageMissing, packageCaseStatus } from '@/lib/investigation';
import { closeFoundWithinTx, lockQcManifests } from '@/services/qc-rejection-service';
import { currentItemsFirst } from '@/lib/qc-result';
import { getQcEditLock, qcLockItemInclude, qcLockOrderSelect } from '@/services/qc-result-service';
import { syncDiscrepancyAfterQcEdit } from '@/services/warehouse-handover-service';
import { prisma } from '@/lib/prisma';
import { RmaStatus, type ItemOwnership } from '@/types/domain';
import { RmaStateMachine, DispositionService } from '@/services/rma-service';
import type { DispositionResult } from '@/services/strategies/disposition-strategy';
import { releaseBinCapacityWithinTx } from '@/services/disposition-execution-service';
import { resolveShipOutDispositionFromQcAction } from '@/constants/rma';
import { qcReceiveSchema, scannedCodeMatches, type QcReceiveInput } from '@/lib/qc-receive';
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
      const item = await tx.returnItem.findUnique({
        where: { id: validated.returnItemId },
        include: {
          ...qcLockItemInclude,
          returnOrder: { include: { shipments: qcLockOrderSelect.shipments } },
          inspectionRecords: { orderBy: { inspectedAt: 'desc' }, select: { systemQuantity: true } },
        },
      });

      if (!item) {
        throw new Error(`Barang retur dengan ID "${validated.returnItemId}" tidak ditemukan.`);
      }

      const order = item.returnOrder;

      const lock = getQcEditLock(item, order, validated.shipmentId);
      if (lock) throw new Error(`Hasil QC ${order.rmaNumber} (${item.sku}) terkunci. ${lock}`);

      const received = validated.shipmentId
        ? order.shipments.find((s) => s.id === validated.shipmentId)?.qcReceivedAt
        : order.qcReceivedAt;
      // Data lama yang sudah pernah dinilai bisa tidak punya catatan penerimaan.
      if (!received && item.inspectionRecords.length === 0) {
        throw new Error(`Paket ${order.rmaNumber} belum di-scan terima QC, jadi belum bisa dinilai.`);
      }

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
      const target = {
        qcCategoryCode: isStorage ? option.code : null,
        qcCategoryLabel: isStorage ? option.label : null,
        qcActionCode: isStorage ? null : option.code,
        qcActionLabel: isStorage ? null : option.label,
      };

      const systemQuantity = systemQuantityOf(item, item.inspectionRecords);
      const grade = gradeFromChecks(checks, systemQuantity);

      const activeInvestigation = await getActiveInvestigationWithinTx(tx, item.id);

      // 2. Transisi status RMA via State Machine
      // Dari RECEIVED -> UNBOXED -> UNDER_INSPECTION -> GRADED
      // Khusus Re-QC (needsReQc === true), izinkan inspeksi ulang dari GRADED / DISPOSITION_PENDING
      let currentStatus = order.status as RmaStatus;
      const isReQc = Boolean(order.needsReQc);

      if (currentStatus === RmaStatus.RECEIVED) {
        RmaStateMachine.validateTransition(currentStatus, RmaStatus.UNBOXED);
        currentStatus = RmaStatus.UNBOXED;
        RmaStateMachine.validateTransition(currentStatus, RmaStatus.UNDER_INSPECTION);
        currentStatus = RmaStatus.UNDER_INSPECTION;
        RmaStateMachine.validateTransition(currentStatus, RmaStatus.GRADED);
      } else if (currentStatus === RmaStatus.UNBOXED) {
        RmaStateMachine.validateTransition(currentStatus, RmaStatus.UNDER_INSPECTION);
        currentStatus = RmaStatus.UNDER_INSPECTION;
        RmaStateMachine.validateTransition(currentStatus, RmaStatus.GRADED);
      } else if (
        currentStatus === RmaStatus.GRADED ||
        // Barang dikembalikan Packer, sementara barang lain di RMA ini sudah disimpan.
        (activeInvestigation && currentStatus === RmaStatus.DISPOSITION_PENDING) ||
        ((isReQc || Boolean(validated.shipmentId)) &&
          (currentStatus === RmaStatus.DISPOSITION_PENDING ||
            currentStatus === RmaStatus.SETTLED))
      ) {
        // Izinkan input/edit QC ketika order sudah GRADED (misal edit hasil QC atau kedatangan susulan),
        // atau ketika Re-QC / kedatangan susulan diinspeksi saat order sudah masuk tahap disposisi/settled.
      } else {
        RmaStateMachine.validateTransition(currentStatus, RmaStatus.GRADED);
      }

      // 3. Tentukan rekomendasi disposisi dengan Strategy Pattern (ADR-001).
      // Strategy hanya REKOMENDASI (grade + kepemilikan). Penentu jalurnya adalah tujuan
      // barang yang dipilih inspector.
      const strategyRecommendation = DispositionService.determine(
        item.ownershipType as ItemOwnership,
        grade
      );
      const shipOutAction = resolveShipOutDispositionFromQcAction(target.qcActionCode);
      let disposition: DispositionResult = strategyRecommendation;

      // 4. Buat record inspeksi baru (terkait dengan shipmentId & snapshot kategori/action)
      const inspectionRecord = await tx.inspectionRecord.create({
        data: {
          returnItemId: item.id,
          shipmentId: validated.shipmentId || null,
          inspectorId,
          grade,
          ...target,
          ...checks,
          expiryDate: validated.expiryDate,
          serialNumbers: validated.serialNumbers,
          systemQuantity,
          physicalCondition: validated.notes,
          photoUrls: validated.photoUrls,
        },
      });

      // 5. Update data item. Qty fisik menjadi acuan SC, bin, dan Packer (Issue #89).
      await tx.returnItem.update({
        where: { id: item.id },
        data: {
          currentGrade: grade,
          conditionNotes: validated.notes,
          quantity: checks.physicalQuantity,
        },
      });
      const quantityChange = checks.physicalQuantity - item.quantity;
      if (item.currentBinId && quantityChange > 0) {
        await tx.inventoryBin.update({
          where: { id: item.currentBinId },
          data: { currentOccupancy: { increment: quantityChange } },
        });
      } else if (item.currentBinId && quantityChange < 0) {
        await releaseBinCapacityWithinTx(tx, item.currentBinId, -quantityChange);
      }

      // 6. Update status order induk menjadi GRADED (kecuali sudah DISPOSITION_PENDING/SETTLED non-ReQC) & reset flag needsReQc
      const nextOrderStatus =
        isReQc ||
          currentStatus === RmaStatus.UNDER_INSPECTION ||
          currentStatus === RmaStatus.GRADED
          ? RmaStatus.GRADED
          : currentStatus;

      await tx.returnOrder.update({
        where: { id: order.id },
        data: {
          status: nextOrderStatus,
          needsReQc: false,
          reQcReason: null,
        },
      });

      // Tiket QC ulang dari RL: ship-out langsung selesai, selain itu menunggu SC menyimpan kembali.
      const reQcTicket = await tx.rlInstruction.findUnique({ where: { activeKey: item.id } });
      if (
        reQcTicket?.type === 'RE_QC' &&
        reQcTicket.sentToQcAt &&
        !reQcTicket.reQcReturnManifestId &&
        (!reQcTicket.qcDoneAt || shipOutAction)
      ) {
        const now = new Date();
        await tx.rlInstruction.update({
          where: { id: reQcTicket.id },
          data: {
            qcDoneAt: now,
            ...(shipOutAction ? { status: 'DONE', activeKey: null, closedById: inspectorId, closedAt: now } : {}),
          },
        });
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
      await syncDiscrepancyAfterQcEdit(tx, order.id, inspectorId);

      // 7. Catat Audit Log (Immutable Audit Trail)
      await tx.auditLog.create({
        data: {
          entityType: 'ReturnItem',
          entityId: item.id,
          action: isReQc ? 'QC_REINSPECTION_COMPLETED' : 'QC_INSPECTION_COMPLETED',
          previousState: {
            grade: item.currentGrade,
            quantity: item.quantity,
            rmaStatus: order.status,
          },
          newState: {
            grade,
            quantity: checks.physicalQuantity,
            systemQuantity,
            ...target,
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

    const andConditions: Prisma.ReturnOrderWhereInput[] = [
      {
        OR: [
          { shipments: { some: { qcReceivedAt: { not: null } } } },
          { shipments: { none: {} }, qcReceivedAt: { not: null } },
        ],
      },
      // Yang sudah selesai dilihat di QC Result (Issue #69).
      {
        OR: [
          { needsReQc: true },
          {
            shipments: {
              some: {
                qcReceivedAt: { not: null },
                inspectionRecords: { none: {} },
                investigations: { none: { status: { in: [...BLOCKING_INVESTIGATION_STATUSES] } } },
              },
            },
          },
          { shipments: { none: {} }, returnItems: { some: { inspectionRecords: { none: {} } } } },
        ],
      },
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
          orderBy: { shipmentSeq: 'asc' },
          include: {
            handoverManifest: { select: { manifestNumber: true } },
            investigations: qcLockOrderSelect.shipments.select.investigations,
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
      if (packageCaseStatus(returnItems[0] ?? null, order.shipments)) return [];
      return {
        ...order,
        returnItems,
        shipments: order.shipments.filter((s) => !isPackageMissing(s)),
        /** Kedatangan lama yang hasil QC-nya terkunci, jadi tidak ikut QC ulang. */
        lockedShipmentIds: order.shipments
          .filter((s) => returnItems[0] && getQcEditLock(returnItems[0], order, s.id))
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
          orderBy: { shipmentSeq: 'asc' },
          include: {
            handoverManifest: { select: { manifestNumber: true } },
            investigations: qcLockOrderSelect.shipments.select.investigations,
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
   * untuk proses validasi / cross-check penerimaan barang oleh petugas QC
   */
  static async getIncomingQcManifests() {
    const manifests = await prisma.qcHandoverManifest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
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
                  select: {
                    id: true,
                    sku: true,
                    productName: true,
                    quantity: true,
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
              select: {
                id: true,
                sku: true,
                productName: true,
                quantity: true,
              },
            },
          },
        },
      },
    });

    return manifests;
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

    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      let receivedCount = 0;

      const [targetShipments, targetOrders] = await Promise.all([
        tx.returnShipment.findMany({ where: { id: { in: shipmentIds } }, select: { returnOrderId: true, qcHandoverManifestId: true } }),
        tx.returnOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, qcHandoverManifestId: true } }),
      ]);
      const targetIds = [...targetShipments.map((s) => s.returnOrderId), ...targetOrders.map((o) => o.id)];
      await lockQcManifests(tx, [...targetShipments, ...targetOrders].flatMap((t) => t.qcHandoverManifestId ?? []));
      if (targetIds.length > 0) await lockOrders(tx, targetIds);

      if (shipmentIds.length > 0) {
        const shipments = await tx.returnShipment.findMany({
          where: { id: { in: shipmentIds } },
          include: { returnOrder: true },
        });

        if (shipments.length === 0) {
          throw new Error('Data kedatangan paket tidak ditemukan.');
        }

        for (const sh of shipments) {
          if (!sh.qcHandoverAt) {
            throw new Error(
              `Paket ${sh.returnOrder.rmaNumber} (#${sh.shipmentSeq}) belum diserahkan oleh Admin Inbound.`
            );
          }
          if (sh.qcReceivedAt) {
            throw new Error(
              `Paket ${sh.returnOrder.rmaNumber} (#${sh.shipmentSeq}) sudah divalidasi & diterima QC sebelumnya.`
            );
          }
          if (
            method === 'SCAN' &&
            !scannedCodeMatches(scannedCode as string, {
              rmaNumber: sh.returnOrder.rmaNumber,
              trackingNumber: sh.trackingNumber,
            })
          ) {
            throw new Error(
              `Kode scan "${scannedCode}" tidak cocok dengan RMA/resi paket ${sh.returnOrder.rmaNumber} (#${sh.shipmentSeq}).`
            );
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

          if (!sh.returnOrder.qcReceivedAt) {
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
