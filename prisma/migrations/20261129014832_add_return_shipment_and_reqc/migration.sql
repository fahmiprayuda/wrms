-- CreateEnum
CREATE TYPE "ShipmentType" AS ENUM ('MAIN', 'SUPPLEMENTARY', 'RETURN_FROM_SC');

-- AlterTable
ALTER TABLE "return_orders" ADD COLUMN     "needsReQc" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reQcReason" TEXT;

-- CreateTable
CREATE TABLE "return_shipments" (
    "id" TEXT NOT NULL,
    "returnOrderId" TEXT NOT NULL,
    "shipmentSeq" INTEGER NOT NULL DEFAULT 1,
    "shipmentType" "ShipmentType" NOT NULL DEFAULT 'MAIN',
    "trackingNumber" TEXT NOT NULL,
    "courierName" TEXT NOT NULL,
    "koliCount" INTEGER NOT NULL DEFAULT 1,
    "notes" TEXT,
    "handoverAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handoverManifestId" TEXT,
    "qcHandoverAt" TIMESTAMP(3),
    "qcHandoverManifestId" TEXT,
    "receivedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "return_shipments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "return_shipments_returnOrderId_idx" ON "return_shipments"("returnOrderId");

-- CreateIndex
CREATE INDEX "return_shipments_trackingNumber_idx" ON "return_shipments"("trackingNumber");

-- CreateIndex
CREATE UNIQUE INDEX "return_shipments_returnOrderId_shipmentSeq_key" ON "return_shipments"("returnOrderId", "shipmentSeq");

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_returnOrderId_fkey" FOREIGN KEY ("returnOrderId") REFERENCES "return_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_handoverManifestId_fkey" FOREIGN KEY ("handoverManifestId") REFERENCES "handover_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_qcHandoverManifestId_fkey" FOREIGN KEY ("qcHandoverManifestId") REFERENCES "qc_handover_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
