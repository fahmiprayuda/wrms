import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getInboundStatus, INBOUND_STATUSES, type InboundStatus } from '@/lib/inbound-status';
import { isVoided, QC_RESOLUTION_LABELS } from '@/lib/qc-rejection';
import { startOfWibDay, todayInWib } from '@/lib/wib';

const MAX_RANGE_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Batas hasil pencarian, karena semua tanggal ikut dicari. Yang ditampilkan adalah kedatangan terbaru. */
export const MAX_SEARCH_ROWS = 500;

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
    /** Keterangan kasus "Ditolak QC" yang sudah selesai. */
    note: string | null;
    /** Salah input atau belum sampai: tetap tampil, tetapi tidak dihitung. */
    voided: boolean;
}

export type InboundRegisterFilter =
    /** Paket yang masih di inbound dari hari sebelumnya, tanpa batas rentang tanggal. */
    | { view: 'PENDING' }
    /** Semua kedatangan satu RMA atau AWB, tanpa batas rentang tanggal: RMA yang sama bisa datang di hari berbeda. */
    | { view: 'SEARCH'; query: string }
    | { view: 'RANGE'; range: RegisterRange; status: InboundStatus | null };

/** Parameter kosong berarti hari ini; kalau hanya satu sisi diisi, sisi lain mengikutinya. */
export function parseRegisterRange(from?: string | null, to?: string | null, now?: Date): RegisterRange {
    const fallback = from || to || todayInWib(now);
    const parsed = registerRangeSchema.safeParse({ from: from || fallback, to: to || fallback });
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    return parsed.data;
}

const statusSchema = z.enum(INBOUND_STATUSES, 'Status tidak dikenal.');
const querySchema = z
    .string()
    .trim()
    .min(3, 'Ketik minimal 3 karakter No RMA atau AWB.')
    .max(100, 'Pencarian maksimal 100 karakter.');

/** Membaca filter dari URL. Dipakai halaman dan export supaya isinya selalu sama. */
export function parseInboundRegisterFilter(params: URLSearchParams, now?: Date): InboundRegisterFilter {
    const query = params.get('q')?.trim();
    if (query) {
        const parsed = querySchema.safeParse(query);
        if (!parsed.success) throw new Error(parsed.error.issues[0].message);
        return { view: 'SEARCH', query: parsed.data };
    }
    if (params.get('pending') === '1') return { view: 'PENDING' };
    const range = parseRegisterRange(params.get('from'), params.get('to'), now);
    const status = params.get('status');
    if (!status) return { view: 'RANGE', range, status: null };
    const parsed = statusSchema.safeParse(status);
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    return { view: 'RANGE', range, status: parsed.data };
}

/** Baris yang masuk hitungan paket dan koli. */
export const countedRows = <T extends { voided: boolean }>(rows: T[]): T[] => rows.filter((r) => !r.voided);

const notRejected = { qcRejections: { none: { status: 'OPEN' as const } } };

/** Paket pending: belum di-HO ke QC dan diterima sebelum hari ini (WIB). Yang ditolak QC punya tab sendiri. */
const pendingWhere = (now?: Date) => ({
    handoverAt: { lt: startOfWibDay(now) },
    qcHandoverAt: null,
    qcReceivedAt: null,
});

/** Putaran QC ulang bukan paket yang datang dari kurir (Issue #113). */
const arrivalWhere = { shipmentType: { not: 'RE_QC' as const } };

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
        return this.findRows({ handoverAt }, { handoverAt }, { arrivedAt: handoverAt });
    }

    static getPending(now?: Date): Promise<InboundRegisterRow[]> {
        const where = pendingWhere(now);
        return this.findRows({ ...where, ...notRejected }, { ...where, status: 'RECEIVED' }, null);
    }

    /** Kedatangan yang No RMA atau AWB-nya memuat teks ini, urut dari yang paling awal diterima. */
    static async search(query: string): Promise<{ rows: InboundRegisterRow[]; truncated: boolean }> {
        const contains = { contains: query, mode: 'insensitive' as const };
        const ofOrder = { OR: [{ trackingNumber: contains }, { returnOrder: { rmaNumber: contains } }] };
        const rows = await this.findRows(
            ofOrder,
            { OR: [{ trackingNumber: contains }, { rmaNumber: contains }] },
            ofOrder,
            MAX_SEARCH_ROWS + 1
        );
        return { rows: rows.slice(-MAX_SEARCH_ROWS), truncated: rows.length > MAX_SEARCH_ROWS };
    }

    static async countPending(now?: Date): Promise<number> {
        const where = pendingWhere(now);
        const [shipments, legacy] = await Promise.all([
            prisma.returnShipment.count({ where: { ...where, ...arrivalWhere, ...notRejected } }),
            prisma.returnOrder.count({ where: { ...where, ...legacyWhere, status: 'RECEIVED' } }),
        ]);
        return shipments + legacy;
    }

    /** Satu baris per kedatangan fisik (RMA + AWB). */
    private static async findRows(
        shipmentWhere: Prisma.ReturnShipmentWhereInput,
        orderWhere: Prisma.ReturnOrderWhereInput,
        rejectionWhere: Prisma.QcRejectionWhereInput | null,
        /** Hanya sekian kedatangan terbaru dari tiap sumber. */
        take?: number
    ): Promise<InboundRegisterRow[]> {
        const manifestSelect = { select: { logisticsPartner: true, driverName: true } };
        const receiverSelect = { select: { name: true } };

        const [shipments, legacyOrders, removed] = await Promise.all([
            prisma.returnShipment.findMany({
                where: { ...shipmentWhere, ...arrivalWhere },
                orderBy: { handoverAt: 'desc' },
                take,
                include: {
                    returnOrder: { select: { rmaNumber: true } },
                    handoverManifest: manifestSelect,
                    receivedBy: receiverSelect,
                    qcRejections: { where: { status: 'OPEN' }, select: { id: true } },
                },
            }),
            // Data lama yang diterima sebelum ada ReturnShipment.
            prisma.returnOrder.findMany({
                where: { ...orderWhere, ...legacyWhere },
                orderBy: { handoverAt: 'desc' },
                take,
                include: { handoverManifest: manifestSelect, receivedBy: receiverSelect },
            }),
            // Kedatangan yang dibatalkan setelah ditolak QC; datanya disalin ke kasusnya.
            rejectionWhere
                ? prisma.qcRejection.findMany({
                      where: { ...rejectionWhere, status: 'SOLVED', resolution: { not: 'FOUND' } },
                      orderBy: { arrivedAt: 'desc' },
                      take,
                      include: { returnOrder: { select: { rmaNumber: true } }, handoverManifest: manifestSelect, inputBy: receiverSelect },
                  })
                : [],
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
                status: getInboundStatus({ ...s, rejected: s.qcRejections.length > 0 }),
                qcHandoverAt: s.qcHandoverAt,
                qcReceivedAt: s.qcReceivedAt,
                note: null,
                voided: false,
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
                note: null,
                voided: false,
            })),
            ...removed.map((r) => ({
                id: r.id,
                receivedAt: r.arrivedAt,
                rmaNumber: r.returnOrder.rmaNumber,
                trackingNumber: r.trackingNumber,
                koli: r.koliCount,
                boxIndex: r.boxIndex,
                boxRmaCount: r.boxRmaCount,
                logistics: r.handoverManifest?.logisticsPartner ?? r.courierName,
                driverName: r.handoverManifest?.driverName ?? '',
                receiverName: r.inputBy.name,
                status: 'REJECTED_BY_QC' as const,
                qcHandoverAt: null,
                qcReceivedAt: null,
                note: r.resolution && QC_RESOLUTION_LABELS[r.resolution],
                voided: isVoided(r.resolution),
            })),
        ];

        return rows.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
    }

    /** Baris yang tampil untuk filter ini; `all` adalah baris sebelum filter status, untuk jumlah per status. */
    static async getRegister(filter: InboundRegisterFilter) {
        if (filter.view === 'SEARCH') {
            const { rows, truncated } = await this.search(filter.query);
            return { all: rows, rows, truncated };
        }
        const all = filter.view === 'PENDING' ? await this.getPending() : await this.getByRange(filter.range);
        const status = filter.view === 'RANGE' ? filter.status : null;
        return { all, rows: status ? all.filter((r) => r.status === status) : all, truncated: false };
    }
}
