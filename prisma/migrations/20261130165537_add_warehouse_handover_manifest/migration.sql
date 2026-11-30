-- AlterTable
ALTER TABLE "return_orders" ADD COLUMN     "warehouseHandoverManifestId" TEXT,
ADD COLUMN     "weightKg" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "return_shipments" ADD COLUMN     "warehouseHandoverAt" TIMESTAMP(3),
ADD COLUMN     "warehouseHandoverById" TEXT,
ADD COLUMN     "warehouseHandoverManifestId" TEXT,
ADD COLUMN     "warehouseReceivedAt" TIMESTAMP(3),
ADD COLUMN     "warehouseReceivedById" TEXT,
ADD COLUMN     "weightKg" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "warehouse_handover_manifests" (
    "id" TEXT NOT NULL,
    "manifestNumber" TEXT NOT NULL,
    "totalPackages" INTEGER NOT NULL DEFAULT 0,
    "totalWeightKg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT,
    "handedOverById" TEXT NOT NULL,
    "receivedByScId" TEXT,
    "receivedByScName" TEXT NOT NULL,
    "scConfirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "warehouse_handover_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "warehouse_handover_manifests_manifestNumber_key" ON "warehouse_handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "warehouse_handover_manifests_manifestNumber_idx" ON "warehouse_handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "warehouse_handover_manifests_createdAt_idx" ON "warehouse_handover_manifests"("createdAt");

-- AddForeignKey
ALTER TABLE "warehouse_handover_manifests" ADD CONSTRAINT "warehouse_handover_manifests_handedOverById_fkey" FOREIGN KEY ("handedOverById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouse_handover_manifests" ADD CONSTRAINT "warehouse_handover_manifests_receivedByScId_fkey" FOREIGN KEY ("receivedByScId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_orders" ADD CONSTRAINT "return_orders_warehouseHandoverManifestId_fkey" FOREIGN KEY ("warehouseHandoverManifestId") REFERENCES "warehouse_handover_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_orders" ADD CONSTRAINT "return_orders_warehouseHandoverById_fkey" FOREIGN KEY ("warehouseHandoverById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_orders" ADD CONSTRAINT "return_orders_warehouseReceivedById_fkey" FOREIGN KEY ("warehouseReceivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_warehouseHandoverManifestId_fkey" FOREIGN KEY ("warehouseHandoverManifestId") REFERENCES "warehouse_handover_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_warehouseHandoverById_fkey" FOREIGN KEY ("warehouseHandoverById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_warehouseReceivedById_fkey" FOREIGN KEY ("warehouseReceivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
