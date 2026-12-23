import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { todayInWib } from '@/lib/wib';

const MAX_RANGE_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

const isoDate = z.iso.date('Format tanggal harus YYYY-MM-DD.');

export const registerRangeSchema = z
    .object({ from: isoDate, to: isoDate })
    .refine((r) => r.from <= r.to, { message: 'Tanggal awal tidak boleh melewati tanggal akhir.' })
    .refine((r) => Date.parse(r.to) - Date.parse(r.from) < MAX_RANGE_DAYS * DAY_MS, {
        message: `Rentang maksimal ${MAX_RANGE_DAYS} hari.`,
    });

export type RegisterRange = z.infer<typeof registerRangeSchema>;

export interface InboundRegisterRow {
    id: string;
    receivedAt: Date;
    rmaNumber: string;
    trackingNumber: string;
    koli: number;
    logistics: string;
    driverName: string;
    receiverName: string;
}

/** Parameter kosong berarti hari ini; kalau hanya satu sisi diisi, sisi lain mengikutinya. */
export function parseRegisterRange(from?: string | null, to?: string | null, now?: Date): RegisterRange {
    const fallback = from || to || todayInWib(now);
    const parsed = registerRangeSchema.safeParse({ from: from || fallback, to: to || fallback });
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    return parsed.data;
}

/** Batas query [gte, lt) dalam UTC untuk rentang tanggal WIB yang inklusif. */
export function toUtcBounds(range: RegisterRange): { gte: Date; lt: Date } {
    const gte = new Date(`${range.from}T00:00:00+07:00`);
    const lt = new Date(new Date(`${range.to}T00:00:00+07:00`).getTime() + DAY_MS);
    return { gte, lt };
}

export class InboundRegisterService {
    /** Register barang masuk: satu baris per kedatangan fisik (RMA + AWB). */
    static async getRegister(range: RegisterRange): Promise<InboundRegisterRow[]> {
        const handoverAt = toUtcBounds(range);
        const manifestSelect = { select: { logisticsPartner: true, driverName: true } };
        const receiverSelect = { select: { name: true } };

        const [shipments, legacyOrders] = await Promise.all([
            prisma.returnShipment.findMany({
                where: { handoverAt },
                include: {
                    returnOrder: { select: { rmaNumber: true } },
                    handoverManifest: manifestSelect,
                    receivedBy: receiverSelect,
                },
            }),
            // Data lama yang diterima sebelum ada ReturnShipment.
            prisma.returnOrder.findMany({
                where: { isHandoverComplete: true, handoverAt, shipments: { none: {} } },
                include: { handoverManifest: manifestSelect, receivedBy: receiverSelect },
            }),
        ]);

        const rows: InboundRegisterRow[] = [
            ...shipments.map((s) => ({
                id: s.id,
                receivedAt: s.handoverAt,
                rmaNumber: s.returnOrder.rmaNumber,
                trackingNumber: s.trackingNumber,
                koli: s.koliCount,
                logistics: s.handoverManifest?.logisticsPartner ?? s.courierName,
                driverName: s.handoverManifest?.driverName ?? '',
                receiverName: s.receivedBy.name,
            })),
            ...legacyOrders.map((o) => ({
                id: o.id,
                receivedAt: o.handoverAt as Date,
                rmaNumber: o.rmaNumber,
                trackingNumber: o.trackingNumber,
                koli: o.koliCount,
                logistics: o.handoverManifest?.logisticsPartner ?? o.courierName,
                driverName: o.handoverManifest?.driverName ?? '',
                receiverName: o.receivedBy.name,
            })),
        ];

        return rows.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
    }
}
