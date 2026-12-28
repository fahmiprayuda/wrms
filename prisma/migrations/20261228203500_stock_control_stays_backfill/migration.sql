-- Rekap Stock Control untuk data sebelum Issue #121: satu baris per barang, berisi periode terakhirnya di SC.
-- Periode sebelumnya tetap ada di audit log. Qty memakai qty barang sekarang karena qty lamanya tidak tersimpan.

WITH receipts AS (
    -- Checklist SC per kedatangan yang memuat hasil QC barang ini.
    SELECT r."returnItemId", s."warehouseReceivedAt" AS "at", s."warehouseReceivedById" AS "picId"
    FROM "inspection_records" r
    JOIN "return_shipments" s ON s."id" = r."shipmentId"
    WHERE s."warehouseReceivedAt" IS NOT NULL
    UNION
    -- RMA lama tanpa baris kedatangan.
    SELECT r."returnItemId", o."warehouseReceivedAt", o."warehouseReceivedById"
    FROM "inspection_records" r
    JOIN "return_items" i ON i."id" = r."returnItemId"
    JOIN "return_orders" o ON o."id" = i."returnOrderId"
    WHERE r."shipmentId" IS NULL AND o."warehouseReceivedAt" IS NOT NULL
    UNION
    -- Balik dari QC ulang sebelum Issue #113.
    SELECT t."returnItemId", m."createdAt", m."receivedById"
    FROM "rl_instructions" t
    JOIN "re_qc_manifests" m ON m."id" = t."reQcReturnManifestId"
),
entries AS (
    SELECT r.*
    FROM receipts r
    LEFT JOIN LATERAL (
        SELECT d."actionType", d."executedAt"
        FROM "disposition_actions" d
        WHERE d."returnItemId" = r."returnItemId" AND d."executedAt" <= r."at"
        ORDER BY d."executedAt" DESC
        LIMIT 1
    ) decision ON TRUE
    -- Barang yang diputuskan QC langsung ke Packer tidak pernah di SC, walaupun barang lain di RMA-nya diterima SC.
    WHERE decision."actionType" IS NULL
       OR decision."actionType" NOT IN ('RETURN_TO_MERCHANT', 'RETURN_TO_CUSTOMER')
       OR EXISTS (
           SELECT 1 FROM "audit_logs" l
           WHERE l."entityType" = 'ReturnItem' AND l."entityId" = r."returnItemId" AND l."action" = 'SHIP_OUT_DECISION_REVOKED'
             AND l."performedAt" BETWEEN decision."executedAt" AND r."at"
       )
    UNION ALL
    -- Pindah storage membuka periode baru.
    SELECT i."id", l."performedAt", l."performedById"
    FROM "audit_logs" l
    JOIN "return_items" i ON i."id" = l."entityId"
    WHERE l."entityType" = 'ReturnItem' AND l."action" = 'BIN_MOVED'
),
last_entry AS (
    SELECT DISTINCT ON ("returnItemId") "returnItemId", "at", "picId"
    FROM entries
    ORDER BY "returnItemId", "at" DESC
)
INSERT INTO "stock_control_stays" (
    "id", "returnItemId", "activeKey", "quantity", "pcsPerQty", "physicalPcs", "binCode", "binType",
    "enteredAt", "picInId", "exitedAt", "picOutId", "exitReason", "exitDetail", "updatedAt"
)
SELECT
    gen_random_uuid()::text, i."id", CASE WHEN leaving."at" IS NULL THEN i."id" END,
    i."quantity", i."pcsPerQty", i."physicalPcs", storage."code", storage."binType",
    e."at", e."picId", leaving."at", leaving."picId", leaving."reason"::"StockControlExit", leaving."detail", CURRENT_TIMESTAMP
FROM last_entry e
JOIN "return_items" i ON i."id" = e."returnItemId"
-- Kejadian keluar pertama setelah masuk.
LEFT JOIN LATERAL (
    SELECT x.*
    FROM (
        SELECT t."sentToQcAt" AS "at", COALESCE(m."handedOverById", t."handledById") AS "picId", 'RE_QC' AS "reason", NULL AS "detail"
        FROM "rl_instructions" t
        LEFT JOIN "re_qc_manifests" m ON m."id" = t."reQcSentManifestId"
        WHERE t."returnItemId" = i."id" AND t."type" = 'RE_QC'
        UNION ALL
        SELECT l."performedAt", l."performedById", ticket."type"::text, ticket."destinationName"
        FROM "audit_logs" l
        LEFT JOIN LATERAL (
            SELECT t."type", t."destinationName"
            FROM "rl_instructions" t
            WHERE t."returnItemId" = l."entityId" AND t."type" NOT IN ('RE_QC', 'RELOCATION') AND t."createdAt" <= l."performedAt"
            ORDER BY t."createdAt" DESC
            LIMIT 1
        ) ticket ON TRUE
        WHERE l."entityType" = 'ReturnItem' AND l."entityId" = i."id" AND l."action" = 'HANDOVER_TO_PACKER'
        UNION ALL
        SELECT v."bacRecordedAt", v."bacRecordedById", 'LOST', v."bacNumber"
        FROM "item_investigations" v
        WHERE v."returnItemId" = i."id" AND v."status" = 'CLOSED_LOST'
        UNION ALL
        -- Sudah keluar gudang tanpa catatan serah terima dari SC.
        SELECT i."outboundReleasedAt", i."outboundReleasedById", NULL, NULL
    ) x
    WHERE x."at" > e."at"
    ORDER BY x."at"
    LIMIT 1
) leaving ON TRUE
-- Bin terakhir selama periode itu.
LEFT JOIN LATERAL (
    SELECT b."code", b."binType"
    FROM (
        SELECT d."executedAt" AS "at", d."destinationBinId" AS "binId"
        FROM "disposition_actions" d
        WHERE d."returnItemId" = i."id" AND d."actionType" NOT IN ('RETURN_TO_MERCHANT', 'RETURN_TO_CUSTOMER')
        UNION ALL
        SELECT l."performedAt", moved."id"
        FROM "audit_logs" l
        JOIN "inventory_bins" moved ON moved."code" = l."newState"->>'binCode'
        WHERE l."entityType" = 'ReturnItem' AND l."entityId" = i."id" AND l."action" = 'BIN_MOVED'
        UNION ALL
        -- Masih tercatat di rak dari periode sebelumnya, misalnya paket susulan yang belum di-putaway ulang.
        SELECT e."at", current."id"
        FROM "inventory_bins" current
        WHERE current."id" = i."currentBinId" AND leaving."at" IS NULL
          AND current."binType" NOT IN ('INBOUND_STAGING', 'QC_AREA', 'OUTBOUND_STAGING')
    ) placed
    JOIN "inventory_bins" b ON b."id" = placed."binId"
    WHERE placed."at" >= e."at" AND (leaving."at" IS NULL OR placed."at" <= leaving."at")
    ORDER BY placed."at" DESC
    LIMIT 1
) storage ON TRUE;
