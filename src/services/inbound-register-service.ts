import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getInboundStatus, INBOUND_STATUSES, type InboundStatus } from '@/lib/inbound-status';
import { startOfWibDay, todayInWib } from '@/lib/wib';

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
    boxIndex: number | null;
    boxRmaCount: number | null;
    logistics: string;
    driverName: string;
    receiverName: string;
    status: InboundStatus;
    qcHandoverAt: Date | null;
    qcReceivedAt: Date | null;
}

export type InboundRegisterFilter =
    /** Paket yang masih di inbound dari hari sebelumnya, tanpa batas rentang tanggal. */
    | { pending: true }
    | { pending: false; range: RegisterRange; status: InboundStatus | null };

/** Parameter kosong berarti hari ini; kalau hanya satu sisi diisi, sisi lain mengikutinya. */
export function parseRegisterRange(from?: string | null, to?: string | null, now?: Date): RegisterRange {
    const fallback = from || to || todayInWib(now);
    const parsed = registerRangeSchema.safeParse({ from: from || fallback, to: to || fallback });
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    return parsed.data;
}

const statusSchema = z.enum(INBOUND_STATUSES, 'Status tidak dikenal.');

/** Membaca filter dari URL. Dipakai halaman dan export supaya isinya selalu sama. */
export function parseInboundRegisterFilter(params: URLSearchParams, now?: Date): InboundRegisterFilter {
    if (params.get('pending') === '1') return { pending: true };
    const range = parseRegisterRange(params.get('from'), params.get('to'), now);
    const status = params.get('status');
    if (!status) return { pending: false, range, status: null };
    const parsed = statusSchema.safeParse(status);
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    return { pending: false, range, status: parsed.data };
}

/** Paket pending: belum di-HO ke QC dan diterima sebelum hari ini (WIB). */
const pendingWhere = (now?: Date) => ({
    handoverAt: { lt: startOfWibDay(now) },
    qcHandoverAt: null,
    qcReceivedAt: null,
});

const legacyWhere = { isHandoverComplete: true, shipments: { none: {} } };

/** Batas query [gte, lt) dalam UTC untuk rentang tanggal WIB yang inklusif. */
export function toUtcBounds(range: RegisterRange): { gte: Date; lt: Date } {
    const gte = new Date(`${range.from}T00:00:00+07:00`);
    const lt = new Date(new Date(`${range.to}T00:00:00+07:00`).getTime() + DAY_MS);
    return { gte, lt };
}

export class InboundRegisterService {
    /** Paket pada rentang tanggal terima, semua status, urut dari yang paling awal diterima. */
    static getByRange(range: RegisterRange): Promise<InboundRegisterRow[]> {
        const handoverAt = toUtcBounds(range);
        return this.findRows({ handoverAt }, { handoverAt });
    }

    static getPending(now?: Date): Promise<InboundRegisterRow[]> {
        const where = pendingWhere(now);
        return this.findRows(where, { ...where, status: 'RECEIVED' });
    }

    static async countPending(now?: Date): Promise<number> {
        const where = pendingWhere(now);
        const [shipments, legacy] = await Promise.all([
            prisma.returnShipment.count({ where }),
            prisma.returnOrder.count({ where: { ...where, ...legacyWhere, status: 'RECEIVED' } }),
        ]);
        return shipments + legacy;
    }

    /** Satu baris per kedatangan fisik (RMA + AWB). */
    private static async findRows(
        shipmentWhere: Prisma.ReturnShipmentWhereInput,
        orderWhere: Prisma.ReturnOrderWhereInput
    ): Promise<InboundRegisterRow[]> {
        const manifestSelect = { select: { logisticsPartner: true, driverName: true } };
        const receiverSelect = { select: { name: true } };

        const [shipments, legacyOrders] = await Promise.all([
            prisma.returnShipment.findMany({
                where: shipmentWhere,
                include: {
                    returnOrder: { select: { rmaNumber: true } },
                    handoverManifest: manifestSelect,
                    receivedBy: receiverSelect,
                },
            }),
            // Data lama yang diterima sebelum ada ReturnShipment.
            prisma.returnOrder.findMany({
                where: { ...orderWhere, ...legacyWhere },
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
                boxIndex: s.boxIndex,
                boxRmaCount: s.boxRmaCount,
                logistics: s.handoverManifest?.logisticsPartner ?? s.courierName,
                driverName: s.handoverManifest?.driverName ?? '',
                receiverName: s.receivedBy.name,
                status: getInboundStatus(s),
                qcHandoverAt: s.qcHandoverAt,
                qcReceivedAt: s.qcReceivedAt,
            })),
            ...legacyOrders.map((o) => ({
                id: o.id,
                receivedAt: o.handoverAt as Date,
                rmaNumber: o.rmaNumber,
                trackingNumber: o.trackingNumber,
                koli: o.koliCount,
                boxIndex: null,
                boxRmaCount: null,
                logistics: o.handoverManifest?.logisticsPartner ?? o.courierName,
                driverName: o.handoverManifest?.driverName ?? '',
                receiverName: o.receivedBy.name,
                status: getInboundStatus({ ...o, legacyRmaStatus: o.status }),
                qcHandoverAt: o.qcHandoverAt,
                qcReceivedAt: o.qcReceivedAt,
            })),
        ];

        return rows.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
    }

    /** Baris yang tampil untuk filter ini; `all` adalah baris sebelum filter status, untuk jumlah per status. */
    static async getRegister(filter: InboundRegisterFilter) {
        const all = filter.pending ? await this.getPending() : await this.getByRange(filter.range);
        const status = filter.pending ? null : filter.status;
        return { all, rows: status ? all.filter((r) => r.status === status) : all };
    }
}
