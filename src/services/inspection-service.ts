import { prisma } from '@/lib/prisma';
import { RmaStatus, InspectionGrade, type ItemOwnership } from '@/types/domain';
import { RmaStateMachine, DispositionService } from '@/services/rma-service';
import { createInspectionSchema, type CreateInspectionInput } from '@/lib/validators/schemas';
import type { DispositionResult } from '@/services/strategies/disposition-strategy';

export interface InspectionSubmissionResult {
  inspectionRecord: {
    id: string;
    returnItemId: string;
    inspectorId: string;
    grade: InspectionGrade;
    physicalCondition: string;
    sealIntact: boolean;
    matchesDescription: boolean;
    photoUrls: string[];
    notes: string | null;
    inspectedAt: Date;
  };
  dispositionRecommendation: DispositionResult;
  rmaNumber: string;
  itemSku: string;
  productName: string;
}

export class InspectionService {
  /**
   * Catat hasil inspeksi QC & grading barang dengan jaminan ACID Transaction (ADR-003)
   * Mengintegrasikan Strategy Pattern (ADR-001) untuk rekomendasi disposisi otomatis
   * dan State Machine (ADR-002) untuk transisi status RMA yang aman.
   */
  static async recordInspection(
    input: CreateInspectionInput,
    inspectorId: string
  ): Promise<InspectionSubmissionResult> {
    const validated = createInspectionSchema.parse(input);

    return await prisma.$transaction(async (tx) => {
      // 1. Ambil data item dan order induk
      const item = await tx.returnItem.findUnique({
        where: { id: validated.returnItemId },
        include: {
          returnOrder: true,
        },
      });

      if (!item) {
        throw new Error(`Barang retur dengan ID "${validated.returnItemId}" tidak ditemukan.`);
      }

      const order = item.returnOrder;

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
        isReQc &&
        (currentStatus === RmaStatus.GRADED || currentStatus === RmaStatus.DISPOSITION_PENDING)
      ) {
        // Re-QC diperbolehkan ketika ada kedatangan susulan atau kembali dari Service Center
      } else {
        RmaStateMachine.validateTransition(currentStatus, RmaStatus.GRADED);
      }

      // 3. Tentukan rekomendasi disposisi dengan Strategy Pattern (ADR-001)
      const disposition = DispositionService.determine(
        item.ownershipType as ItemOwnership,
        validated.grade as InspectionGrade
      );

      // 4. Buat record inspeksi baru (terkait dengan shipmentId & snapshot kategori/action)
      const inspectionRecord = await tx.inspectionRecord.create({
        data: {
          returnItemId: item.id,
          shipmentId: validated.shipmentId || null,
          inspectorId,
          grade: validated.grade,
          qcCategoryCode: validated.qcCategoryCode || null,
          qcCategoryLabel: validated.qcCategoryLabel || null,
          qcActionCode: validated.qcActionCode || null,
          qcActionLabel: validated.qcActionLabel || null,
          physicalCondition: validated.physicalCondition,
          sealIntact: validated.sealIntact,
          matchesDescription: validated.matchesDescription,
          photoUrls: validated.photoUrls ?? [],
          notes: validated.notes ?? '',
        },
      });

      // 5. Update data item (grade saat ini & catatan kondisi)
      await tx.returnItem.update({
        where: { id: item.id },
        data: {
          currentGrade: validated.grade,
          conditionNotes: validated.physicalCondition,
        },
      });

      // 6. Update status order induk menjadi GRADED & reset flag needsReQc
      await tx.returnOrder.update({
        where: { id: order.id },
        data: {
          status: RmaStatus.GRADED,
          needsReQc: false,
          reQcReason: null,
        },
      });

      // 7. Catat Audit Log (Immutable Audit Trail)
      await tx.auditLog.create({
        data: {
          entityType: 'ReturnItem',
          entityId: item.id,
          action: isReQc ? 'QC_REINSPECTION_COMPLETED' : 'QC_INSPECTION_COMPLETED',
          previousState: {
            grade: item.currentGrade,
            rmaStatus: order.status,
          },
          newState: {
            grade: validated.grade,
            qcCategoryCode: validated.qcCategoryCode || null,
            qcCategoryLabel: validated.qcCategoryLabel || null,
            qcActionCode: validated.qcActionCode || null,
            qcActionLabel: validated.qcActionLabel || null,
            rmaStatus: RmaStatus.GRADED,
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
      };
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
    const where: any = {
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

    if (params?.search) {
      const q = params.search.trim();
      where.OR = [
        { rmaNumber: { contains: q, mode: 'insensitive' } },
        { trackingNumber: { contains: q, mode: 'insensitive' } },
        { returnItems: { some: { productName: { contains: q, mode: 'insensitive' } } } },
        { returnItems: { some: { sku: { contains: q, mode: 'insensitive' } } } },
      ];
    }

    if (params?.tradeType && params.tradeType !== 'ALL') {
      where.tradeType = params.tradeType;
    }

    if (params?.status && params.status !== 'ALL') {
      where.status = params.status;
    }

    const orders = await prisma.returnOrder.findMany({
      where,
      orderBy: [
        { isHandoverComplete: 'desc' },
        { createdAt: 'desc' },
      ],
      include: {
        returnItems: {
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
            qcHandoverManifest: { select: { manifestNumber: true } },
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
        receivedBy: {
          select: { name: true, email: true },
        },
      },
    });

    return orders;
  }

  /**
   * Cari detail RMA spesifik untuk meja QC (fast scan atau direct click)
   */
  static async getRmaDetail(rmaOrTracking: string) {
    const clean = rmaOrTracking.trim();
    if (!clean) return null;

    return await prisma.returnOrder.findFirst({
      where: {
        OR: [
          { rmaNumber: { equals: clean, mode: 'insensitive' } },
          { trackingNumber: { equals: clean, mode: 'insensitive' } },
        ],
      },
      include: {
        returnItems: {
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
            qcHandoverManifest: { select: { manifestNumber: true } },
          },
        },
        receivedBy: {
          select: { name: true, email: true },
        },
      },
    });
  }
}
