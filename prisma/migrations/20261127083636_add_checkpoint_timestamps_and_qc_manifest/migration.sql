-- AlterTable
ALTER TABLE "return_orders" ADD COLUMN     "qcHandoverAt" TIMESTAMP(3),
ADD COLUMN     "qcHandoverById" TEXT,
ADD COLUMN     "qcHandoverManifestId" TEXT,
ADD COLUMN     "qcReceivedAt" TIMESTAMP(3),
ADD COLUMN     "qcReceivedById" TEXT,
ADD COLUMN     "warehouseHandoverAt" TIMESTAMP(3),
ADD COLUMN     "warehouseHandoverById" TEXT,
ADD COLUMN     "warehouseReceivedAt" TIMESTAMP(3),
ADD COLUMN     "warehouseReceivedById" TEXT;

-- CreateTable
CREATE TABLE "qc_handover_manifests" (
    "id" TEXT NOT NULL,
    "manifestNumber" TEXT NOT NULL,
    "totalKoli" INTEGER NOT NULL DEFAULT 0,
    "totalPackages" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "handedOverById" TEXT NOT NULL,
    "receivedByQcName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qc_handover_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "qc_handover_manifests_manifestNumber_key" ON "qc_handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "qc_handover_manifests_manifestNumber_idx" ON "qc_handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "qc_handover_manifests_createdAt_idx" ON "qc_handover_manifests"("createdAt");

-- CreateIndex
CREATE INDEX "return_orders_qcHandoverManifestId_idx" ON "return_orders"("qcHandoverManifestId");

-- AddForeignKey
ALTER TABLE "qc_handover_manifests" ADD CONSTRAINT "qc_handover_manifests_handedOverById_fkey" FOREIGN KEY ("handedOverById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_orders" ADD CONSTRAINT "return_orders_qcHandoverManifestId_fkey" FOREIGN KEY ("qcHandoverManifestId") REFERENCES "qc_handover_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
