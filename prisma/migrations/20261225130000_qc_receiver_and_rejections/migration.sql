-- CreateEnum
CREATE TYPE "QcRejectionStatus" AS ENUM ('OPEN', 'SOLVED');

-- CreateEnum
CREATE TYPE "QcRejectionResolution" AS ENUM ('MISINPUT', 'NOT_ARRIVED', 'FOUND', 'LOST');

-- AlterTable
ALTER TABLE "qc_handover_manifests" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "completedById" TEXT,
ADD COLUMN     "receivedByQcId" TEXT;

-- CreateTable
CREATE TABLE "qc_rejections" (
    "id" TEXT NOT NULL,
    "activeKey" TEXT,
    "returnOrderId" TEXT NOT NULL,
    "shipmentId" TEXT,
    "qcManifestId" TEXT NOT NULL,
    "status" "QcRejectionStatus" NOT NULL DEFAULT 'OPEN',
    "reason" TEXT NOT NULL,
    "handedOverById" TEXT NOT NULL,
    "rejectedById" TEXT NOT NULL,
    "rejectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "shipmentType" "ShipmentType" NOT NULL,
    "trackingNumber" TEXT NOT NULL,
    "courierName" TEXT NOT NULL,
    "koliCount" INTEGER NOT NULL,
    "boxId" TEXT,
    "boxIndex" INTEGER,
    "boxRmaCount" INTEGER,
    "arrivedAt" TIMESTAMP(3) NOT NULL,
    "handoverManifestId" TEXT,
    "inputById" TEXT NOT NULL,
    "resolution" "QcRejectionResolution",
    "resolutionNotes" TEXT,
    "correctRmaNumber" TEXT,
    "bacNumber" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "arrivedShipmentId" TEXT,
    "reArrivalApprovedById" TEXT,
    "reArrivalApprovedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qc_rejections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "qc_rejections_activeKey_key" ON "qc_rejections"("activeKey");

-- CreateIndex
CREATE INDEX "qc_rejections_returnOrderId_idx" ON "qc_rejections"("returnOrderId");

-- CreateIndex
CREATE INDEX "qc_rejections_status_idx" ON "qc_rejections"("status");

-- CreateIndex
CREATE INDEX "qc_rejections_correctRmaNumber_idx" ON "qc_rejections"("correctRmaNumber");

-- CreateIndex
CREATE INDEX "qc_rejections_arrivedAt_idx" ON "qc_rejections"("arrivedAt");

-- AddForeignKey
ALTER TABLE "qc_handover_manifests" ADD CONSTRAINT "qc_handover_manifests_receivedByQcId_fkey" FOREIGN KEY ("receivedByQcId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_handover_manifests" ADD CONSTRAINT "qc_handover_manifests_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejections" ADD CONSTRAINT "qc_rejections_returnOrderId_fkey" FOREIGN KEY ("returnOrderId") REFERENCES "return_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejections" ADD CONSTRAINT "qc_rejections_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "return_shipments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejections" ADD CONSTRAINT "qc_rejections_arrivedShipmentId_fkey" FOREIGN KEY ("arrivedShipmentId") REFERENCES "return_shipments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejections" ADD CONSTRAINT "qc_rejections_qcManifestId_fkey" FOREIGN KEY ("qcManifestId") REFERENCES "qc_handover_manifests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejections" ADD CONSTRAINT "qc_rejections_handoverManifestId_fkey" FOREIGN KEY ("handoverManifestId") REFERENCES "handover_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejections" ADD CONSTRAINT "qc_rejections_inputById_fkey" FOREIGN KEY ("inputById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejections" ADD CONSTRAINT "qc_rejections_handedOverById_fkey" FOREIGN KEY ("handedOverById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejections" ADD CONSTRAINT "qc_rejections_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejections" ADD CONSTRAINT "qc_rejections_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_rejections" ADD CONSTRAINT "qc_rejections_reArrivalApprovedById_fkey" FOREIGN KEY ("reArrivalApprovedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Manifest lama yang semua paketnya sudah diterima QC dianggap selesai. Penerimanya memang tidak pernah
-- dicatat, jadi "completedById" dibiarkan kosong.
UPDATE "qc_handover_manifests" m
SET "completedAt" = COALESCE(
  (SELECT MAX(s."qcReceivedAt") FROM "return_shipments" s WHERE s."qcHandoverManifestId" = m."id"),
  (SELECT MAX(o."qcReceivedAt") FROM "return_orders" o WHERE o."qcHandoverManifestId" = m."id"),
  m."createdAt"
)
WHERE NOT EXISTS (
  SELECT 1 FROM "return_shipments" s
  WHERE s."qcHandoverManifestId" = m."id" AND s."qcReceivedAt" IS NULL
)
AND NOT EXISTS (
  SELECT 1 FROM "return_orders" o
  WHERE o."qcHandoverManifestId" = m."id" AND o."qcReceivedAt" IS NULL AND o."status" = 'UNDER_INSPECTION'
    AND NOT EXISTS (SELECT 1 FROM "return_shipments" s WHERE s."returnOrderId" = o."id")
);
