import { randomUUID } from 'node:crypto';
import { lockSequence } from '@/lib/sequence-lock';
import type { Prisma } from '@prisma/client';
import { startOfWibDay, wibDateStamp } from '@/lib/wib';
import { comebackItems, releasedItems } from '@/lib/comeback';
import { currentItemsFirst } from '@/lib/qc-result';
import { prisma } from '@/lib/prisma';
import { lockOrders } from '@/lib/row-lock';
import { MasterDataService } from '@/services/master-data-service';
import { ensureFirstArrival, QcRejectionService } from '@/services/qc-rejection-service';
import { isValidKoli, KOLI_RANGE_MESSAGE, MERGED_KOLI } from '@/constants/koli';
import { COMEBACK_SHIPMENT_TYPES, UNKNOWN_SENDER } from '@/constants/rma';
import { assignBoxes, findKoliProblem } from '@/lib/shared-awb';
import { z } from 'zod';

export const REPEAT_SHIPMENT_TYPES = [
  'SUPPLEMENTARY',
  'RETURN_FROM_SC',
  'RETURN_FROM_MP',
  'EXCHANGE_REPLACEMENT',
] as const;

export type RepeatShipmentType = (typeof REPEAT_SHIPMENT_TYPES)[number];

export interface SuggestedReturnContext {
  suggestedShipmentType: RepeatShipmentType;
  alertTitle: string;
  alertDescription: string;
  lastActionLabel?: string | null;
  lastActionAt?: string | null;
}

export const scannedItemSchema = z.object({
  rmaNumber: z.string().min(1, 'Kode RMA wajib diisi.').trim(),
  trackingNumber: z.string().min(1, 'Nomor resi (AWB) wajib diisi.').trim(),
  koliCount: z.number().refine((n) => n === MERGED_KOLI || isValidKoli(n), KOLI_RANGE_MESSAGE).default(1),
  isSupplementary: z.boolean().optional().default(false),
  shipmentType: z.enum(REPEAT_SHIPMENT_TYPES).optional(),
  supplementaryNotes: z.string().optional().default(''),
});

export const createHandoverSchema = z.object({
  logisticsPartner: z.string().min(1, 'Nama logistik/ekspedisi wajib diisi.').trim(),
  driverName: z.string().min(1, 'Nama kurir / driver wajib diisi.').trim(),
  driverPhone: z.string().optional().default(''),
  vehiclePlate: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  scannedItems: z
    .array(scannedItemSchema).min(1, 'Minimal 1 paket yang diserahterimakan.')
    .superRefine((items, ctx) => {
      const problem = findKoliProblem(items);
      if (problem) ctx.addIssue({ code: 'custom', message: problem });
    }),
});

export type CreateHandoverInput = z.infer<typeof createHandoverSchema>;

export function detectRepeatShipmentContext(order: {
  rmaNumber: string;
  returnItems?: Array<{
    id: string;
    arrivalId: string | null;
    previousItemId: string | null;
    mergedIntoId: string | null;
    outboundReleasedAt?: Date | null;
    instructions?: Array<{ type: string; closedAt?: Date | string | null }>;
    inspectionRecords?: Array<{
      qcActionCode?: string | null;
      qcActionLabel?: string | null;
      inspectedAt?: Date | string;
    }>;
    dispositionActions?: Array<{
      actionType?: string | null;
      executedAt?: Date | string;
    }>;
  }>;
}): SuggestedReturnContext {
  // Barang yang sudah kembali punya baris baru, jadi tiket pada baris lamanya tidak dipakai lagi.
  const items = order.returnItems ?? [];
  const firstItem = releasedItems(items)[0] ?? currentItemsFirst(items)[0];
  const lastTicket = firstItem?.instructions?.at(-1);
  const lastTicketType = lastTicket?.type;
  if (lastTicketType === 'EXCHANGE_SUPPLIER') {
    return {
      suggestedShipmentType: 'EXCHANGE_REPLACEMENT',
      alertTitle: 'Terdeteksi Barang Pengganti Tukar Guling',
      alertDescription: `RMA ${order.rmaNumber} terakhir dikirim ke supplier untuk tukar guling. Kemungkinan paket ini adalah barang penggantinya.`,
      lastActionLabel: 'Tukar Guling (Supplier)',
      lastActionAt: null,
    };
  }

  const lastInspection = firstItem?.inspectionRecords?.[0];
  const lastDisposition = firstItem?.dispositionActions?.[0];

  const actionText = `${lastInspection?.qcActionCode || ''} ${lastInspection?.qcActionLabel || ''}`.toUpperCase();
  const dispType = (lastDisposition?.actionType || '').toUpperCase();

  // Hasil QC lama mencatat Service Center sebagai action; sekarang lewat tiket RL (Issue #89).
  const isFromSc =
    lastTicketType === 'SEND_TO_SERVICE_CENTER' ||
    dispType === 'SEND_TO_SC' ||
    actionText.includes('SERVICE CENTER') ||
    actionText.includes('SERVICE_CENTER') ||
    /\bSC\b/.test(actionText);

  if (isFromSc) {
    const rawAt = lastTicket?.closedAt || lastDisposition?.executedAt || lastInspection?.inspectedAt;
    return {
      suggestedShipmentType: 'RETURN_FROM_SC',
      alertTitle: 'Terdeteksi Balikan dari Service Center',
      alertDescription: `RMA ${order.rmaNumber} terakhir diarahkan/dikirim ke Service Center. Kemungkinan paket ini adalah barang balikan hasil servis.`,
      lastActionLabel: lastInspection?.qcActionLabel || 'Service Center',
      lastActionAt: rawAt ? new Date(rawAt).toISOString() : null,
    };
  }

  const isFromMp =
    dispType === 'RETURN_TO_MERCHANT' ||
    actionText.includes('MERCHANT') ||
    /\bMP\b/.test(actionText);

  if (isFromMp) {
    const rawAt = lastDisposition?.executedAt || lastInspection?.inspectedAt;
    return {
      suggestedShipmentType: 'RETURN_FROM_MP',
      alertTitle: 'Terdeteksi Balikan Gagal Kirim MP / Merchant',
      alertDescription: `RMA ${order.rmaNumber} terakhir diarahkan/dikirim ke MP / Merchant. Kemungkinan paket ini kembali karena alamat tidak ketemu atau ditolak.`,
      lastActionLabel: lastInspection?.qcActionLabel || 'Kirim ke MP',
      lastActionAt: rawAt ? new Date(rawAt).toISOString() : null,
    };
  }

  return {
    suggestedShipmentType: 'SUPPLEMENTARY',
    alertTitle: 'RMA Sudah Pernah Diterima (Kemungkinan Paket Susulan)',
    alertDescription: `RMA ${order.rmaNumber} sudah tercatat di gudang dan belum tercatat keluar ke SC/MP. Kemungkinan ini adalah paket susulan / kelengkapan.`,
    lastActionLabel: lastInspection?.qcActionLabel || null,
    lastActionAt: lastInspection?.inspectedAt
      ? new Date(lastInspection.inspectedAt).toISOString()
      : null,
  };
}

/**
 * Barang yang sudah keluar lalu datang lagi mendapat baris baru; baris lama tetap sebagai riwayat. Barang lain dari
 * RMA yang sama tidak ikut (Issue #139).
 * `previousItemId` yang unik mencegah satu barang lama digandakan dua kali.
 */
export async function recreateReleasedItemsWithinTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  arrival: { id: string; shipmentType: string },
  reason: string
) {
  const items = await tx.returnItem.findMany({
    where: { returnOrderId: orderId },
    orderBy: { createdAt: 'asc' },
    include: { instructions: { where: { status: 'DONE' }, orderBy: { closedAt: 'asc' }, select: { type: true } } },
  });
  const gone = comebackItems(items, arrival.shipmentType);
  if (gone.length === 0) return 0;

  await tx.returnItem.createMany({
    data: gone.map((i) => ({
      returnOrderId: orderId,
      previousItemId: i.id,
      arrivalId: arrival.id,
      packageContent: i.packageContent,
      sku: i.sku,
      productName: i.productName,
      quantity: i.quantity,
      tradeType: i.tradeType,
      ownershipType: i.ownershipType,
      merchantName: i.merchantName,
    })),
  });
  await tx.returnOrder.update({ where: { id: orderId }, data: { needsReQc: true, reQcReason: reason } });
  return gone.length;
}

/** Kasus "Ditolak QC" yang masih terbuka untuk kedatangan pertama RMA dan paketnya belum datang lagi. */
function findUnclaimedRejection(db: Prisma.TransactionClient, orderId: string) {
  return db.qcRejection.findFirst({
    where: {
      returnOrderId: orderId,
      status: 'OPEN',
      shipmentType: 'MAIN',
      arrivedShipmentId: null,
      shipment: { qcHandoverAt: null },
    },
  });
}

export class HandoverService {
  /**
   * Cari data paket retur berdasarkan RMA atau No. Resi (AWB).
   * AWB yang membawa beberapa RMA mengembalikan daftar RMA-nya, supaya petugas scan RMA satu per satu.
   */
  static async lookupCode(code: string) {
    const clean = code.trim();
    if (!clean) return null;

    const byRma = await this.lookupRma(clean);
    if (byRma) return byRma;

    const where = { trackingNumber: { equals: clean, mode: 'insensitive' as const } };
    const [orders, masters] = await Promise.all([
      prisma.returnOrder.findMany({ where, select: { rmaNumber: true } }),
      prisma.masterRmaOrder.findMany({ where, select: { rmaNumber: true } }),
    ]);
    const rmaNumbers = [...new Set([...orders, ...masters].map((o) => o.rmaNumber.toUpperCase()))].sort();
    if (rmaNumbers.length > 1) return { source: 'SHARED_AWB' as const, trackingNumber: clean, rmaNumbers };
    return rmaNumbers.length === 1 ? await this.lookupRma(rmaNumbers[0]) : null;
  }

  /** Prioritas: tabel operasional (return_orders), lalu Master Data (master_rma_orders). */
  private static async lookupRma(rmaNumber: string) {

    const order = await prisma.returnOrder.findFirst({
      where: { rmaNumber: { equals: rmaNumber, mode: 'insensitive' } },
      include: {
        returnItems: {
          include: {
            inspectionRecords: {
              orderBy: { inspectedAt: 'desc' },
              take: 1,
            },
            dispositionActions: {
              orderBy: { executedAt: 'desc' },
              take: 1,
            },
            instructions: { where: { status: 'DONE' }, orderBy: { closedAt: 'asc' }, select: { type: true, closedAt: true } },
          },
        },
        handoverManifest: true,
        shipments: {
          orderBy: { shipmentSeq: 'asc' },
        },
      },
    });

    if (order) {
      const [rejectionAlert, openCase] = await Promise.all([
        QcRejectionService.getScanAlert(order.id, order.isHandoverComplete),
        findUnclaimedRejection(prisma, order.id),
      ]);
      // Paket pertamanya ditolak QC karena tidak ada, jadi yang datang sekarang adalah kedatangan pertama.
      const isAlreadyInWarehouse = order.isHandoverComplete && !openCase;
      return {
        ...order,
        source: 'OPERATIONAL' as const,
        rejectionAlert,
        isAlreadyInWarehouse,
        suggestedReturnContext: isAlreadyInWarehouse ? detectRepeatShipmentContext(order) : null,
      };
    }

    return await MasterDataService.lookupByRma(rmaNumber);
  }

  /**
   * Selesaikan Sesi Serah Terima Kurir & Buat Bukti Handover Manifest
   */
  static async createManifest(input: CreateHandoverInput, receivedById: string) {
    const parsed = createHandoverSchema.safeParse(input);
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    const validated = parsed.data;

    return await prisma.$transaction(async (tx) => {
      // 1. Generate Manifest Number: MNF-YYYYMMDD-XXXX
      const today = new Date();
      const dateStr = wibDateStamp(today);
      const todayStart = startOfWibDay(today);

      await lockSequence(tx, 'MNF');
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
      const known = await tx.returnOrder.findMany({
        where: { OR: validated.scannedItems.map((it) => ({ rmaNumber: { equals: it.rmaNumber, mode: 'insensitive' as const } })) },
        select: { id: true },
      });
      if (known.length > 0) await lockOrders(tx, known.map((o) => o.id));

      for (const item of assignBoxes(validated.scannedItems, () => randomUUID())) {
        const box = { boxId: item.boxId, boxIndex: item.boxIndex, boxRmaCount: item.boxRmaCount };
        const existing = await tx.returnOrder.findFirst({
          // Hanya lewat RMA: satu AWB bisa membawa beberapa RMA.
          where: { rmaNumber: { equals: item.rmaNumber, mode: 'insensitive' } },
        });

        const openCase =
          existing?.isHandoverComplete && !item.isSupplementary ? await findUnclaimedRejection(tx, existing.id) : null;

        if (existing && openCase) {
          const handoverTime = new Date();
          const trackingNumber = item.trackingNumber || existing.trackingNumber;
          const courierName = validated.logisticsPartner || existing.courierName;
          const last = await tx.returnShipment.aggregate({ where: { returnOrderId: existing.id }, _max: { shipmentSeq: true } });
          const arrival = await tx.returnShipment.create({
            data: {
              returnOrderId: existing.id,
              shipmentSeq: (last._max.shipmentSeq ?? 0) + 1,
              shipmentType: 'MAIN',
              trackingNumber,
              courierName,
              koliCount: item.koliCount,
              ...box,
              handoverAt: handoverTime,
              handoverManifestId: manifest.id,
              receivedById,
            },
          });
          await tx.returnOrder.update({ where: { id: existing.id }, data: { trackingNumber, courierName, koliCount: item.koliCount } });
          await tx.qcRejection.update({ where: { id: openCase.id }, data: { arrivedShipmentId: arrival.id } });
          await tx.auditLog.create({
            data: {
              entityType: 'ReturnOrder',
              entityId: existing.id,
              action: 'QC_REJECTION_PACKAGE_ARRIVED',
              newState: { rejectionId: openCase.id, trackingNumber, koliCount: item.koliCount, manifestNumber },
              performedById: receivedById,
            },
          });
          updatedOrderIds.push(existing.id);
        } else if (existing) {
          if (existing.isHandoverComplete) {
            if (!item.isSupplementary) {
              throw new Error(
                `Paket ${existing.rmaNumber} sudah pernah diterima di gudang. Tandai sebagai paket susulan jika ini kelengkapan/koli tertinggal.`
              );
            }

            // Tanpa ini, paket yang datang lagi tercatat sebagai kedatangan pertamanya (Issue #137).
            await ensureFirstArrival(tx, existing.id);
            const last = await tx.returnShipment.aggregate({
              where: { returnOrderId: existing.id },
              _max: { shipmentSeq: true },
            });
            const nextSeq = (last._max.shipmentSeq ?? 0) + 1;
            const shipmentAwb = item.trackingNumber || existing.trackingNumber;
            const resolvedShipmentType = item.shipmentType || 'SUPPLEMENTARY';
            const defaultNotesMap: Record<RepeatShipmentType, string> = {
              SUPPLEMENTARY: 'Susulan kelengkapan / koli tertinggal di hub',
              RETURN_FROM_SC: 'Balikan dari Service Center',
              RETURN_FROM_MP: 'Balikan gagal kirim MP / alamat tidak ketemu',
              EXCHANGE_REPLACEMENT: 'Barang pengganti tukar guling',
            };

            const arrival = await tx.returnShipment.create({
              data: {
                returnOrderId: existing.id,
                shipmentSeq: nextSeq,
                shipmentType: resolvedShipmentType,
                trackingNumber: shipmentAwb,
                courierName: validated.logisticsPartner || existing.courierName,
                koliCount: item.koliCount,
                ...box,
                notes: item.supplementaryNotes || defaultNotesMap[resolvedShipmentType],
                handoverAt: new Date(),
                handoverManifestId: manifest.id,
                receivedById,
              },
            });

            await tx.auditLog.create({
              data: {
                entityType: 'ReturnOrder',
                entityId: existing.id,
                action:
                  resolvedShipmentType === 'SUPPLEMENTARY'
                    ? 'SUPPLEMENTARY_SHIPMENT_RECEIVED'
                    : 'REPEAT_SHIPMENT_RECEIVED',
                newState: {
                  shipmentSeq: nextSeq,
                  shipmentType: resolvedShipmentType,
                  trackingNumber: shipmentAwb,
                  koliCount: item.koliCount,
                  manifestNumber,
                },
                performedById: receivedById,
              },
            });

            if (COMEBACK_SHIPMENT_TYPES.includes(resolvedShipmentType)) {
              await recreateReleasedItemsWithinTx(tx, existing.id, arrival, defaultNotesMap[resolvedShipmentType]);
            }

            updatedOrderIds.push(existing.id);
          } else {
            const lost = await tx.qcRejection.findFirst({
              where: { returnOrderId: existing.id, resolution: 'LOST', reArrivalApprovedAt: null },
            });
            if (lost) {
              throw new Error(
                `RMA ${existing.rmaNumber} pernah dinyatakan hilang. Minta Warehouse Lead mengizinkannya di tab "Ditolak QC".`
              );
            }

            const handoverTime = new Date();
            await tx.returnOrder.update({
              where: { id: existing.id },
              data: {
                handoverManifestId: manifest.id,
                isHandoverComplete: true,
                handoverAt: handoverTime,
                koliCount: item.koliCount,
                trackingNumber: item.trackingNumber || existing.trackingNumber,
                courierName: validated.logisticsPartner || existing.courierName,
              },
            });

            const existingShipmentCount = await tx.returnShipment.count({
              where: { returnOrderId: existing.id },
            });
            if (existingShipmentCount === 0) {
              await tx.returnShipment.create({
                data: {
                  returnOrderId: existing.id,
                  shipmentSeq: 1,
                  shipmentType: 'MAIN',
                  trackingNumber: item.trackingNumber || existing.trackingNumber,
                  courierName: validated.logisticsPartner || existing.courierName,
                  koliCount: item.koliCount,
                  ...box,
                  handoverAt: handoverTime,
                  handoverManifestId: manifest.id,
                  receivedById,
                },
              });
            }

            updatedOrderIds.push(existing.id);
          }
        } else {
          // Cek apakah paket ada di Master Data eksternal (master_rma_orders)
          const master = await MasterDataService.lookupByRma(item.rmaNumber, tx);

          const handoverTime = new Date();
          const finalAwb = item.trackingNumber || master?.trackingNumber || '';
          const finalCourier = validated.logisticsPartner || master?.courierName || 'Lainnya';

          const created = await tx.returnOrder.create({
            data: {
              rmaNumber: master?.rmaNumber || item.rmaNumber,
              orderItemId: master?.orderItemId || null,
              trackingNumber: finalAwb,
              courierName: finalCourier,
              senderName: master?.senderName || UNKNOWN_SENDER,
              senderContact: master?.senderContact || '',
              tradeType: master?.tradeType || 'TD',
              koliCount: item.koliCount,
              notes: master?.notes || '',
              status: 'RECEIVED',
              isHandoverComplete: true,
              handoverAt: handoverTime,
              handoverManifestId: manifest.id,
              receivedById,
              ...(master?.returnItems && master.returnItems.length > 0
                ? {
                    returnItems: {
                      create: master.returnItems.map((mi) => ({
                        sku: mi.sku,
                        productName: mi.productName,
                        quantity: mi.quantity,
                        tradeType: mi.tradeType,
                        ownershipType: mi.ownershipType,
                        merchantName: mi.merchantName,
                      })),
                    },
                  }
                : {}),
              shipments: {
                create: {
                  shipmentSeq: 1,
                  shipmentType: 'MAIN',
                  trackingNumber: finalAwb,
                  courierName: finalCourier,
                  koliCount: item.koliCount,
                  ...box,
                  handoverAt: handoverTime,
                  handoverManifestId: manifest.id,
                  receivedById,
                },
              },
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

      // 6. Return manifest lengkap dengan data ReturnOrder & ReturnShipment
      return await tx.handoverManifest.findUnique({
        where: { id: manifest.id },
        include: {
          returnOrders: {
            include: {
              returnItems: true,
            },
          },
          returnShipments: {
            include: {
              returnOrder: {
                select: {
                  id: true,
                  rmaNumber: true,
                  tradeType: true,
                  status: true,
                },
              },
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
