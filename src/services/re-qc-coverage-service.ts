/** Paket susulan yang dinilai bersama QC ulang, untuk query (Issue #135). Hanya membaca. */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

/**
 * Padanan SQL dari `coveringRound`: waktu hasil QC ulang yang mencakup paket susulan `s`, atau NULL. RMA dengan
 * beberapa barang (data lama) tidak dihitung, karena barang mana yang dibawa susulannya tidak tercatat.
 */
export const coveredAtSql = Prisma.sql`(
    SELECT MIN(t."qcDoneAt")
    FROM return_shipments round
    JOIN rl_instructions t ON t.id = round."rlInstructionId"
    WHERE round."returnOrderId" = s."returnOrderId" AND round."shipmentType" = 'RE_QC'
      AND s."shipmentType" = 'SUPPLEMENTARY' AND s."qcReceivedAt" <= t."qcDoneAt"
      AND NOT EXISTS (
          SELECT 1 FROM item_investigations v
          WHERE v."returnShipmentId" = s.id AND v."openedAt" <= t."qcDoneAt"
            AND (v."resolvedAt" IS NULL OR v."resolvedAt" > t."qcDoneAt")
      )
      AND (
          SELECT COUNT(*) FROM return_items i
          WHERE i."returnOrderId" = s."returnOrderId" AND i."previousItemId" IS NULL
      ) = 1
)`;

/** Paket susulan tanpa form sendiri yang sudah dinilai bersama QC ulang. */
export async function findCoveredArrivalIds(): Promise<string[]> {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT s.id
        FROM return_shipments s
        WHERE s."shipmentType" = 'SUPPLEMENTARY' AND s."qcReceivedAt" IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM inspection_records r WHERE r."shipmentId" = s.id)
          AND ${coveredAtSql} IS NOT NULL`;
    return rows.map((r) => r.id);
}
