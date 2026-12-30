/** Riwayat Task yang sudah selesai, dari audit log (Issue #129). Hanya membaca. */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { utc } from '@/lib/sql';
import { historyStart, TASK_HISTORY_LIMIT, type TaskHistoryEntry } from '@/lib/task-history';
import { finishedWork } from '@/lib/tasks';

type HistoryRow = Omit<TaskHistoryEntry, 'label'>;

export class TaskHistoryService {
    /**
     * Pekerjaan yang diselesaikan akun dengan peran ini, terbaru di atas. Satu serah terima menjadi satu baris.
     * `role` selalu dari sesi, bukan dari permintaan.
     */
    static async getRecent(role: string | null | undefined, now: Date = new Date()): Promise<TaskHistoryEntry[]> {
        const { labels, role: performerRole } = finishedWork(role);
        const actions = Object.keys(labels);
        if (actions.length === 0) return [];

        // Audit log mencatat per barang, per RMA, per paket, atau per manifest; semuanya dibawa ke nomor RMA.
        // Tanggalnya WIB (UTC+7), supaya pekerjaan tanpa manifest terpisah per hari operasional.
        const rows = await prisma.$queryRaw<HistoryRow[]>`
            WITH finished AS (
                SELECT l.action, l."performedById", l."performedAt",
                    COALESCE(l."newState"->>'manifestNumber', l."newState"->>'qcManifestNumber', m."manifestNumber") AS "manifestNumber",
                    COALESCE(
                        i."returnOrderId", s."returnOrderId", mi."returnOrderId",
                        CASE WHEN l."entityType" = 'ReturnOrder' THEN l."entityId" END
                    ) AS "returnOrderId"
                FROM audit_logs l
                LEFT JOIN return_items i ON l."entityType" = 'ReturnItem' AND i.id = l."entityId"
                LEFT JOIN return_shipments s ON l."entityType" = 'ReturnShipment' AND s.id = l."entityId"
                LEFT JOIN outbound_handover_manifests m ON l."entityType" = 'OutboundHandoverManifest' AND m.id = l."entityId"
                LEFT JOIN return_items mi ON mi."outboundHandoverManifestId" = m.id
                WHERE l."performedAt" >= ${utc(historyStart(now))} AND l.action IN (${Prisma.join(actions)})
            )
            SELECT f.action, u.id AS "personId", u.name AS person, f."manifestNumber",
                COALESCE(ARRAY_AGG(DISTINCT o."rmaNumber") FILTER (WHERE o.id IS NOT NULL), '{}') AS "rmaNumbers",
                MAX(f."performedAt") AS "finishedAt"
            FROM finished f
            JOIN users u ON u.id = f."performedById"
            LEFT JOIN return_orders o ON o.id = f."returnOrderId"
            WHERE ${performerRole ? Prisma.sql`u.role::text = ${performerRole}` : Prisma.sql`TRUE`}
            GROUP BY f.action, u.id, u.name, f."manifestNumber", CAST(f."performedAt" + INTERVAL '7 hours' AS date)
            ORDER BY "finishedAt" DESC, f.action
            LIMIT ${TASK_HISTORY_LIMIT}`;
        return rows.map((row) => ({ ...row, label: labels[row.action] }));
    }
}
