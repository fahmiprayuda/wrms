-- CreateEnum
CREATE TYPE "PackageContent" AS ENUM ('MAIN_PRODUCT', 'ACCESSORY', 'OTHER');

-- AlterTable
ALTER TABLE "inspection_records" ADD COLUMN     "packageContent" "PackageContent";

-- AlterTable
ALTER TABLE "return_items" ADD COLUMN     "arrivalId" TEXT,
ADD COLUMN     "mergedIntoId" TEXT,
ADD COLUMN     "packageContent" "PackageContent";

-- AlterTable
ALTER TABLE "return_shipments" ADD COLUMN     "mergeTicketId" TEXT;

-- CreateIndex
CREATE INDEX "return_items_arrivalId_idx" ON "return_items"("arrivalId");

-- CreateIndex
CREATE INDEX "return_items_mergedIntoId_idx" ON "return_items"("mergedIntoId");

-- CreateIndex
CREATE INDEX "return_shipments_mergeTicketId_idx" ON "return_shipments"("mergeTicketId");

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_mergeTicketId_fkey" FOREIGN KEY ("mergeTicketId") REFERENCES "rl_instructions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_arrivalId_fkey" FOREIGN KEY ("arrivalId") REFERENCES "return_shipments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "return_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Paket susulan yang sudah dinilai bersama QC ulang (Issue #135) ditautkan ke tiketnya. Aturannya sama dengan yang berlaku
-- sebelum migrasi ini: sudah di-scan saat hasil QC ulang disimpan, tidak sedang dicari, dan RMA-nya hanya punya satu barang.
UPDATE "return_shipments" s
SET "mergeTicketId" = (
    SELECT t."id"
    FROM "return_shipments" round
    JOIN "rl_instructions" t ON t."id" = round."rlInstructionId"
    WHERE round."returnOrderId" = s."returnOrderId" AND round."shipmentType" = 'RE_QC' AND s."qcReceivedAt" <= t."qcDoneAt"
      AND NOT EXISTS (
          SELECT 1 FROM "item_investigations" v
          WHERE v."returnShipmentId" = s."id" AND v."openedAt" <= t."qcDoneAt"
            AND (v."resolvedAt" IS NULL OR v."resolvedAt" > t."qcDoneAt")
      )
    ORDER BY t."qcDoneAt"
    LIMIT 1
)
WHERE s."shipmentType" = 'SUPPLEMENTARY' AND s."qcReceivedAt" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "inspection_records" r WHERE r."shipmentId" = s."id")
  AND (
      SELECT COUNT(*) FROM "return_items" i
      WHERE i."returnOrderId" = s."returnOrderId" AND i."previousItemId" IS NULL
  ) = 1;

-- Permintaan QC dari form susulan yang tiketnya masih berjalan tetap menyatukan paket itu.
UPDATE "return_shipments" s
SET "mergeTicketId" = t."id"
FROM "return_items" i
JOIN "rl_instructions" t ON t."activeKey" = i."id" AND t."type" = 'RE_QC' AND t."qcDoneAt" IS NULL
WHERE i."returnOrderId" = s."returnOrderId" AND s."mergeTicketId" IS NULL
  AND s."shipmentType" = 'SUPPLEMENTARY' AND s."qcReceivedAt" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "inspection_records" r WHERE r."shipmentId" = s."id")
  AND NOT EXISTS (SELECT 1 FROM "item_investigations" v WHERE v."returnShipmentId" = s."id" AND v."status" <> 'RESOLVED')
  AND EXISTS (
      SELECT 1 FROM "audit_logs" a
      WHERE a."entityId" = i."id" AND a."action" = 'RE_QC_REQUESTED' AND a."newState"->>'ticketNumber' = t."ticketNumber"
  );

-- Barang yang keluar lalu datang lagi: kedatangan yang membawanya dibuat sesaat sebelum baris barangnya.
UPDATE "return_items" i
SET "arrivalId" = (
    SELECT s."id"
    FROM "return_shipments" s
    WHERE s."returnOrderId" = i."returnOrderId" AND s."createdAt" <= i."createdAt"
      AND s."shipmentType" IN ('RETURN_FROM_SC', 'RETURN_FROM_MP', 'EXCHANGE_REPLACEMENT')
    ORDER BY s."createdAt" DESC
    LIMIT 1
)
WHERE i."previousItemId" IS NOT NULL;
