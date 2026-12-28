-- Data QC ulang sebelum Issue #113. Dipisah dari migrasi skema karena nilai enum baru belum bisa dipakai
-- di transaksi yang menambahkannya.

-- Kasus dari QC menunjuk ke kedatangan paket.
UPDATE "item_investigations" SET "source" = 'QC' WHERE "returnShipmentId" IS NOT NULL;

-- Tiket QC ulang yang fisiknya pernah diserahkan ke QC, bernomor per RMA.
CREATE TEMP TABLE "re_qc_backfill" AS
SELECT
    t."id" AS "ticketId",
    t."ticketNumber",
    t."returnItemId",
    t."sentToQcAt",
    t."qcDoneAt",
    t."status" = 'DONE' AS "wasDone",
    i."returnOrderId",
    COALESCE(sent."handedOverById", t."handledById", t."createdById") AS "sentById",
    sent."receivedById" AS "qcReceiverId",
    back."createdAt" AS "returnedAt",
    back."handedOverById" AS "returnedById",
    back."receivedById" AS "scReceiverId",
    LEAD(t."sentToQcAt") OVER (PARTITION BY t."returnItemId" ORDER BY t."sentToQcAt", t."id") AS "nextSentAt",
    ROW_NUMBER() OVER (PARTITION BY i."returnOrderId" ORDER BY t."sentToQcAt", t."id")::int AS "reQcSeq"
FROM "rl_instructions" t
JOIN "return_items" i ON i."id" = t."returnItemId"
LEFT JOIN "re_qc_manifests" sent ON sent."id" = t."reQcSentManifestId"
LEFT JOIN "re_qc_manifests" back ON back."id" = t."reQcReturnManifestId"
WHERE t."type" = 'RE_QC' AND t."sentToQcAt" IS NOT NULL;

-- RMA lama tanpa baris kedatangan: putaran QC ulang tidak boleh menjadi satu-satunya barisnya.
INSERT INTO "return_shipments" (
    "id", "returnOrderId", "shipmentSeq", "shipmentType", "trackingNumber", "courierName", "koliCount",
    "handoverAt", "handoverManifestId", "receivedById",
    "qcHandoverAt", "qcHandoverManifestId", "qcReceivedAt", "qcReceivedById", "qcReceiveMethod", "qcReceiveManualReason",
    "weightKg", "warehouseHandoverAt", "warehouseHandoverById", "warehouseReceivedAt", "warehouseReceivedById", "warehouseHandoverManifestId",
    "scValidationStatus", "scActualWeightKg", "scActualQty", "scDiscrepancyNotes", "scNotes",
    "scValidatedAt", "scValidatedById", "scResolvedAt", "scResolvedById", "createdAt", "updatedAt"
)
SELECT
    gen_random_uuid()::text, o."id", 1, 'MAIN', o."trackingNumber", o."courierName", o."koliCount",
    COALESCE(o."handoverAt", o."receivedAt"), o."handoverManifestId", o."receivedById",
    o."qcHandoverAt", o."qcHandoverManifestId", o."qcReceivedAt", o."qcReceivedById", o."qcReceiveMethod", o."qcReceiveManualReason",
    o."weightKg", o."warehouseHandoverAt", o."warehouseHandoverById", o."warehouseReceivedAt", o."warehouseReceivedById", o."warehouseHandoverManifestId",
    o."scValidationStatus", o."scActualWeightKg", o."scActualQty", o."scDiscrepancyNotes", o."scNotes",
    o."scValidatedAt", o."scValidatedById", o."scResolvedAt", o."scResolvedById", COALESCE(o."handoverAt", o."receivedAt"), CURRENT_TIMESTAMP
FROM "return_orders" o
WHERE o."id" IN (SELECT "returnOrderId" FROM "re_qc_backfill")
  AND NOT EXISTS (SELECT 1 FROM "return_shipments" s WHERE s."returnOrderId" = o."id");

-- Satu baris per putaran. Barangnya sudah ada di antrean QC tanpa scan terima, jadi penerimaannya dicatat manual.
-- `warehouseReceivedAt` hanya diisi untuk barang yang belum ditaruh di rak: itu yang memasukkannya ke antrean Putaway.
INSERT INTO "return_shipments" (
    "id", "returnOrderId", "shipmentSeq", "reQcSeq", "shipmentType", "rlInstructionId",
    "trackingNumber", "courierName", "koliCount", "handoverAt", "receivedById",
    "qcHandoverAt", "qcReceivedAt", "qcReceivedById", "qcReceiveMethod", "qcReceiveManualReason",
    "warehouseHandoverAt", "warehouseHandoverById", "warehouseReceivedAt", "warehouseReceivedById",
    "scValidationStatus", "scValidatedAt", "scValidatedById", "createdAt", "updatedAt"
)
SELECT
    gen_random_uuid()::text, b."returnOrderId", arrival."shipmentSeq", b."reQcSeq", 'RE_QC', b."ticketId",
    arrival."trackingNumber", arrival."courierName", 1, b."sentToQcAt", b."sentById",
    b."sentToQcAt", b."sentToQcAt", b."qcReceiverId", 'MANUAL', 'Diserahkan sebelum QC Ulang memakai scan terima.',
    b."returnedAt", b."returnedById",
    CASE WHEN b."wasDone" THEN NULL ELSE b."returnedAt" END,
    CASE WHEN b."wasDone" THEN NULL ELSE b."scReceiverId" END,
    (CASE WHEN b."returnedAt" IS NULL THEN 'PENDING' ELSE 'MATCHED' END)::"ScValidationStatus",
    b."returnedAt", b."scReceiverId", b."sentToQcAt", CURRENT_TIMESTAMP
FROM "re_qc_backfill" b
CROSS JOIN LATERAL (
    SELECT s."shipmentSeq", s."trackingNumber", s."courierName"
    FROM "return_shipments" s
    WHERE s."returnOrderId" = b."returnOrderId" AND s."shipmentType" <> 'RE_QC'
    -- Kedatangan terakhir sebelum QC ulang; jam yang tidak runtut memakai kedatangan pertama.
    ORDER BY s."handoverAt" <= b."sentToQcAt" DESC,
             CASE WHEN s."handoverAt" <= b."sentToQcAt" THEN -s."shipmentSeq" ELSE s."shipmentSeq" END
    LIMIT 1
) arrival;

-- Hasil QC ulang dulu tercatat di kedatangan sebelumnya. Hasil kedatangan yang baru datang setelahnya tidak ikut.
UPDATE "inspection_records" r
SET "shipmentId" = round."id"
FROM "re_qc_backfill" b
JOIN "return_shipments" round ON round."rlInstructionId" = b."ticketId"
WHERE r."returnItemId" = b."returnItemId"
  AND r."inspectedAt" >= b."sentToQcAt"
  AND (b."nextSentAt" IS NULL OR r."inspectedAt" < b."nextSentAt")
  AND NOT EXISTS (
      SELECT 1 FROM "return_shipments" later
      WHERE later."id" = r."shipmentId" AND later."handoverAt" > b."sentToQcAt"
  );

-- Hasil lama tanpa kedatangan milik kedatangan pertama. Tanpa tautan ini, serah terima QC ulang ke SC ikut dihitung untuknya.
UPDATE "inspection_records" r
SET "shipmentId" = first."id"
FROM "return_items" i
JOIN "return_shipments" first ON first."returnOrderId" = i."returnOrderId" AND first."shipmentSeq" = 1 AND first."reQcSeq" = 0
WHERE i."id" = r."returnItemId"
  AND r."shipmentId" IS NULL
  AND i."returnOrderId" IN (SELECT "returnOrderId" FROM "re_qc_backfill");

-- Penanda QC ulang di RMA hanya dipakai lagi oleh barang yang datang kembali.
UPDATE "return_orders" o
SET "needsReQc" = false, "reQcReason" = NULL
FROM "re_qc_backfill" b
WHERE o."id" = b."returnOrderId" AND o."needsReQc" AND o."reQcReason" LIKE b."ticketNumber" || ':%';

-- Tiket selesai saat QC menyimpan hasilnya; sisanya lewat QC → Stock Control seperti barang baru.
UPDATE "rl_instructions" t
SET "status" = 'DONE', "activeKey" = NULL, "closedAt" = t."qcDoneAt", "closedById" = COALESCE(result."inspectorId", t."handledById"), "updatedAt" = CURRENT_TIMESTAMP
FROM "re_qc_backfill" b
LEFT JOIN LATERAL (
    SELECT r."inspectorId" FROM "inspection_records" r
    JOIN "return_shipments" round ON round."id" = r."shipmentId" AND round."rlInstructionId" = b."ticketId"
    ORDER BY r."inspectedAt" LIMIT 1
) result ON TRUE
WHERE t."id" = b."ticketId" AND b."qcDoneAt" IS NOT NULL AND NOT b."wasDone";

DROP TABLE "re_qc_backfill";
