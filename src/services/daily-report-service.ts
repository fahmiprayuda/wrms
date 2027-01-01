/** Sumber angka Laporan Harian (Issue #131). Hanya membaca. */
import {
    buildPeriods,
    buildReport,
    defaultRange,
    REPORT_VIEWS,
    type ArrivalFact,
    type CaseFact,
    type EventFact,
    type ReportFacts,
    type ReportFilter,
    type StockFact,
} from '@/lib/daily-report';
import { prisma } from '@/lib/prisma';
import { utc } from '@/lib/sql';
import { todayInWib } from '@/lib/wib';
import { registerRangeSchema } from '@/services/inbound-register-service';

/** Membaca filter dari URL. Dipakai halaman dan export supaya isinya selalu sama. */
export function parseReportFilter(params: URLSearchParams, now: Date = new Date()): ReportFilter {
    const view = REPORT_VIEWS.find((v) => v === params.get('view')) ?? 'day';
    const from = params.get('from');
    const to = params.get('to');
    if (!from && !to) return { view, ...defaultRange(view, now) };
    // Kalau hanya satu sisi diisi, sisi lain mengikutinya, sama seperti Register Inbound.
    const parsed = registerRangeSchema.safeParse({ from: from || to, to: to || from });
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    if (parsed.data.from > todayInWib(now)) throw new Error('Tanggal awal tidak boleh melewati hari ini.');
    return { view, ...parsed.data };
}

/**
 * Paket yang datang atau selesai di-QC dalam rentang ini, ditambah yang masih menunggu QC. Aturan kedatangannya
 * sama dengan `InboundRegisterService`: tanpa putaran QC ulang, tanpa salah input dan barang yang belum sampai,
 * tetapi barang hilang tetap dihitung pernah datang.
 */
const findArrivals = (start: Date, end: Date) => prisma.$queryRaw<ArrivalFact[]>`
    WITH by_arrival AS (
        SELECT "shipmentId", MIN("inspectedAt") AS "firstQcAt"
        FROM inspection_records
        WHERE "shipmentId" IS NOT NULL
        GROUP BY "shipmentId"
    ),
    -- Hasil QC lama tanpa kedatangan milik kedatangan pertama.
    by_order AS (
        SELECT i."returnOrderId", MIN(r."inspectedAt") AS "firstQcAt"
        FROM inspection_records r
        JOIN return_items i ON i.id = r."returnItemId"
        WHERE r."shipmentId" IS NULL
        GROUP BY i."returnOrderId"
    ),
    arrivals AS (
        SELECT s.id, s."returnOrderId", s."handoverAt" AS "arrivedAt", s."koliCount" AS koli,
            COALESCE(s."qcHandoverAt", s."qcReceivedAt") AS "sentToQcAt",
            -- Yang disatukan lewat QC ulang tidak punya form sendiri (Issue #135, #139).
            COALESCE(LEAST(q."firstQcAt", CASE WHEN s."shipmentSeq" = 1 THEN old."firstQcAt" END), (
                SELECT t."qcDoneAt" FROM rl_instructions t WHERE t.id = s."mergeTicketId"
            )) AS "firstQcAt"
        FROM return_shipments s
        LEFT JOIN by_arrival q ON q."shipmentId" = s.id
        LEFT JOIN by_order old ON old."returnOrderId" = s."returnOrderId"
        WHERE s."shipmentType" <> 'RE_QC'
        UNION ALL
        -- Data lama yang diterima sebelum ada ReturnShipment. Waktu serah terimanya bisa kosong walaupun sudah diproses.
        SELECT o.id, o.id, o."handoverAt", o."koliCount",
            COALESCE(o."qcHandoverAt", o."qcReceivedAt", CASE WHEN o.status <> 'RECEIVED' THEN o."handoverAt" END),
            old."firstQcAt"
        FROM return_orders o
        LEFT JOIN by_order old ON old."returnOrderId" = o.id
        WHERE o."isHandoverComplete" AND NOT EXISTS (SELECT 1 FROM return_shipments s WHERE s."returnOrderId" = o.id)
        UNION ALL
        -- Hilang setelah ditolak QC: baris kedatangannya sudah dihapus, salinannya ada di kasusnya.
        SELECT j.id, j."returnOrderId", j."arrivedAt", j."koliCount", NULL, NULL
        FROM qc_rejections j
        WHERE j.resolution = 'LOST'
    )
    SELECT a.id, o."rmaNumber", a."arrivedAt", a.koli, a."sentToQcAt", a."firstQcAt", o.status = 'CANCELLED' AS cancelled
    FROM arrivals a
    JOIN return_orders o ON o.id = a."returnOrderId"
    WHERE a."arrivedAt" < ${utc(end)}
      AND (a."firstQcAt" IS NULL OR a."firstQcAt" >= ${utc(start)} OR a."arrivedAt" >= ${utc(start)})`;

/**
 * Kasus yang terbuka dalam rentang ini, ditambah semua yang hilang supaya paketnya tidak kembali ke Pending QC.
 * Penolakan memakai `createdAt`, karena `rejectedAt` berubah saat paket yang sama ditolak lagi. Waktu serah
 * terimanya dibaca dari audit log, karena penolakan mengosongkannya di kedatangan.
 */
const findCases = (start: Date, end: Date) => prisma.$queryRaw<CaseFact[]>`
    SELECT c."arrivalId", o."rmaNumber", c."openedAt", c."closedAt", c.lost, c."sentToQcAt"
    FROM (
        SELECT v."returnShipmentId" AS "arrivalId", COALESCE(i."returnOrderId", s."returnOrderId") AS "returnOrderId",
            v."openedAt", v."resolvedAt" AS "closedAt", v.status = 'CLOSED_LOST' AS lost, NULL::timestamp AS "sentToQcAt"
        FROM item_investigations v
        LEFT JOIN return_items i ON i.id = v."returnItemId"
        LEFT JOIN return_shipments s ON s.id = v."returnShipmentId"
        UNION ALL
        SELECT COALESCE(j."shipmentId", j.id), j."returnOrderId",
            j."createdAt", j."resolvedAt", COALESCE(j.resolution = 'LOST', FALSE),
            (SELECT MIN(l."performedAt") FROM audit_logs l
             WHERE l."entityType" = 'ReturnOrder' AND l."entityId" = j."returnOrderId"
               AND l.action = 'HANDOVER_TO_QC' AND l."performedAt" >= j."arrivedAt")
        FROM qc_rejections j
    ) c
    JOIN return_orders o ON o.id = c."returnOrderId"
    WHERE c."openedAt" < ${utc(end)} AND (c."closedAt" IS NULL OR c."closedAt" >= ${utc(start)} OR c.lost)`;

/** Hasil pertama tiap putaran QC ulang. */
const findReQc = (start: Date, end: Date) => prisma.$queryRaw<EventFact[]>`
    SELECT o."rmaNumber", MIN(r."inspectedAt") AS at
    FROM return_shipments s
    JOIN inspection_records r ON r."shipmentId" = s.id
    JOIN return_orders o ON o.id = s."returnOrderId"
    WHERE s."shipmentType" = 'RE_QC'
    GROUP BY s.id, o."rmaNumber"
    HAVING MIN(r."inspectedAt") >= ${utc(start)} AND MIN(r."inspectedAt") < ${utc(end)}`;

/**
 * Barang yang disimpan Stock Control dalam rentang ini, sumber yang sama dengan Rekap di Storage. Pindah storage
 * menutup baris lama dan membuka baris baru, jadi masa simpannya dihitung dari baris pertama sampai baris yang
 * keluarnya bukan karena pindah.
 */
const findStock = (start: Date, end: Date) => prisma.$queryRaw<StockFact[]>`
    SELECT o."rmaNumber", entry."enteredAt", leaving."exitedAt"
    FROM stock_control_stays entry
    JOIN LATERAL (
        SELECT s."exitedAt"
        FROM stock_control_stays s
        WHERE s."returnItemId" = entry."returnItemId" AND s."enteredAt" >= entry."enteredAt" AND s."exitReason" IS DISTINCT FROM 'RELOCATION'
        ORDER BY s."enteredAt"
        LIMIT 1
    ) leaving ON TRUE
    JOIN return_items i ON i.id = entry."returnItemId"
    JOIN return_orders o ON o.id = i."returnOrderId"
    WHERE entry."enteredAt" < ${utc(end)} AND (leaving."exitedAt" IS NULL OR leaving."exitedAt" >= ${utc(start)})
      AND NOT EXISTS (
          SELECT 1 FROM stock_control_stays moved
          WHERE moved."returnItemId" = entry."returnItemId" AND moved."exitReason" = 'RELOCATION' AND moved."exitedAt" = entry."enteredAt"
      )`;

/** Diserahkan ke kurir, sumber yang sama dengan Register Outbound. */
const findShipped = (start: Date, end: Date) => prisma.$queryRaw<ReportFacts['shipped']>`
    SELECT DISTINCT o."rmaNumber", m."createdAt" AS at, k.id AS "koliId"
    FROM courier_handover_manifests m
    JOIN kolis k ON k."courierManifestId" = m.id
    JOIN return_items i ON i."packageCode" = k.code
    JOIN return_orders o ON o.id = i."returnOrderId"
    WHERE m."createdAt" >= ${utc(start)} AND m."createdAt" < ${utc(end)}`;

/** Kedatangan pertama yang tercatat, atau null bila belum ada. */
async function findFirstArrival(): Promise<Date | null> {
    const [{ first }] = await prisma.$queryRaw<{ first: Date | null }[]>`
        SELECT LEAST(
            (SELECT MIN("handoverAt") FROM return_shipments),
            (SELECT MIN("handoverAt") FROM return_orders WHERE "isHandoverComplete"),
            (SELECT MIN("arrivedAt") FROM qc_rejections WHERE resolution = 'LOST')
        ) AS first`;
    return first;
}

export class DailyReportService {
    /** Baris laporan dari yang paling lama. */
    static async getReport(filter: ReportFilter, now: Date = new Date()) {
        const firstArrival = await findFirstArrival();
        const requested = buildPeriods(filter, now);
        // Periode sebelum pencatatan dimulai akan terbaca sebagai sepi, padahal datanya memang belum ada.
        const periods = firstArrival ? requested.filter((p) => p.end > firstArrival) : [];
        const recordedSince = periods.length < requested.length ? firstArrival : null;
        if (periods.length === 0) return { rows: [], recordedSince };

        const { start } = periods[0];
        const { end } = periods[periods.length - 1];
        const [arrivals, cases, reQc, stock, shipped] = await Promise.all([
            findArrivals(start, end),
            findCases(start, end),
            findReQc(start, end),
            findStock(start, end),
            findShipped(start, end),
        ]);
        return { rows: buildReport(periods, { arrivals, cases, reQc, stock, shipped }), recordedSince };
    }
}
export type DailyReport = Awaited<ReturnType<typeof DailyReportService.getReport>>;
