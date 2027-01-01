-- RMA yang kedatangan pertamanya hanya tercatat di return_orders: paket yang datang lagi menjadi kedatangan nomor 1 (Issue #137).
-- Kedatangan yang dibatalkan tidak ikut, karena pembatalan menyamakan waktu terima RMA dengan kedatangan yang tersisa.
CREATE TEMP TABLE "lost_first_arrival" AS
SELECT o."id" AS "returnOrderId", gen_random_uuid()::text AS "shipmentId", first."id" AS "nextId", first."handoverAt" AS "nextAt"
FROM "return_orders" o
CROSS JOIN LATERAL (
    SELECT s."id", s."shipmentType", s."handoverAt"
    FROM "return_shipments" s
    WHERE s."returnOrderId" = o."id" AND s."shipmentType" <> 'RE_QC'
    ORDER BY s."shipmentSeq"
    LIMIT 1
) first
WHERE o."isHandoverComplete" AND first."shipmentType" <> 'MAIN' AND o."handoverAt" < first."handoverAt";

-- Dua langkah, supaya nomor urut tidak sempat bentrok di tengah update.
UPDATE "return_shipments" SET "shipmentSeq" = "shipmentSeq" + 100000
WHERE "returnOrderId" IN (SELECT "returnOrderId" FROM "lost_first_arrival");
UPDATE "return_shipments" SET "shipmentSeq" = "shipmentSeq" - 99999
WHERE "returnOrderId" IN (SELECT "returnOrderId" FROM "lost_first_arrival");

-- Serah terima paket berikutnya ke QC menimpa waktu dan manifest di return_orders, jadi aslinya dibaca dari audit log.
-- Kedatangan pertama yang belum sampai ke QC tetap tercatat masih di Inbound.
INSERT INTO "return_shipments" (
    "id", "returnOrderId", "shipmentSeq", "shipmentType", "trackingNumber", "courierName", "koliCount",
    "handoverAt", "handoverManifestId", "receivedById",
    "qcHandoverAt", "qcHandoverManifestId", "qcReceivedAt", "qcReceivedById", "qcReceiveMethod", "qcReceiveManualReason",
    "weightKg", "warehouseHandoverAt", "warehouseHandoverById", "warehouseReceivedAt", "warehouseReceivedById", "warehouseHandoverManifestId",
    "scValidationStatus", "scActualWeightKg", "scActualQty", "scDiscrepancyNotes", "scNotes",
    "scValidatedAt", "scValidatedById", "scResolvedAt", "scResolvedById", "createdAt", "updatedAt"
)
SELECT
    l."shipmentId", o."id", 1, 'MAIN', o."trackingNumber", o."courierName", o."koliCount",
    o."handoverAt", o."handoverManifestId", o."receivedById",
    COALESCE(
        (sent."state"->>'qcHandoverAt')::timestamptz AT TIME ZONE 'UTC',
        CASE WHEN o."qcHandoverAt" < l."nextAt" THEN o."qcHandoverAt" END,
        CASE WHEN received."own" THEN o."qcReceivedAt" END
    ),
    COALESCE(sentManifest."id", CASE WHEN o."qcHandoverAt" < l."nextAt" THEN o."qcHandoverManifestId" END),
    CASE WHEN received."own" THEN o."qcReceivedAt" END,
    CASE WHEN received."own" THEN o."qcReceivedById" END,
    CASE WHEN received."own" THEN o."qcReceiveMethod" END,
    CASE WHEN received."own" THEN o."qcReceiveManualReason" END,
    o."weightKg", o."warehouseHandoverAt", o."warehouseHandoverById", o."warehouseReceivedAt", o."warehouseReceivedById", o."warehouseHandoverManifestId",
    o."scValidationStatus", o."scActualWeightKg", o."scActualQty", o."scDiscrepancyNotes", o."scNotes",
    o."scValidatedAt", o."scValidatedById", o."scResolvedAt", o."scResolvedById", o."handoverAt", CURRENT_TIMESTAMP
FROM "lost_first_arrival" l
JOIN "return_orders" o ON o."id" = l."returnOrderId"
CROSS JOIN LATERAL (SELECT o."qcReceivedAt" < l."nextAt" AS "own") received
LEFT JOIN LATERAL (
    SELECT a."newState" AS "state"
    FROM "audit_logs" a
    WHERE a."entityId" = o."id" AND a."action" = 'HANDOVER_TO_QC' AND a."createdAt" < l."nextAt"
    ORDER BY a."createdAt" DESC
    LIMIT 1
) sent ON TRUE
LEFT JOIN "qc_handover_manifests" sentManifest ON sentManifest."manifestNumber" = sent."state"->>'qcManifestNumber';

-- Hasil QC sebelum paket berikutnya datang adalah milik kedatangan pertama, juga yang sudah ditautkan QC ulang ke paket itu.
UPDATE "inspection_records" r
SET "shipmentId" = l."shipmentId"
FROM "lost_first_arrival" l
JOIN "return_items" i ON i."returnOrderId" = l."returnOrderId"
WHERE r."returnItemId" = i."id"
  AND (r."shipmentId" IS NULL OR (r."shipmentId" = l."nextId" AND r."inspectedAt" < l."nextAt"));

DROP TABLE "lost_first_arrival";
