-- CreateEnum
CREATE TYPE "TradeType" AS ENUM ('TD', 'TC', 'CC');

-- AlterTable
ALTER TABLE "return_items" ADD COLUMN     "tradeType" "TradeType" NOT NULL DEFAULT 'TD',
ALTER COLUMN "ownershipType" SET DEFAULT 'FIRST_PARTY';

-- AlterTable
ALTER TABLE "return_orders" ADD COLUMN     "handoverAt" TIMESTAMP(3),
ADD COLUMN     "handoverManifestId" TEXT,
ADD COLUMN     "isHandoverComplete" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "koliCount" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "tradeType" "TradeType" NOT NULL DEFAULT 'TD';

-- CreateTable
CREATE TABLE "handover_manifests" (
    "id" TEXT NOT NULL,
    "manifestNumber" TEXT NOT NULL,
    "logisticsPartner" TEXT NOT NULL,
    "driverName" TEXT NOT NULL,
    "driverPhone" TEXT,
    "vehiclePlate" TEXT,
    "totalKoli" INTEGER NOT NULL DEFAULT 0,
    "totalPackages" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "receivedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "handover_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "handover_manifests_manifestNumber_key" ON "handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "handover_manifests_manifestNumber_idx" ON "handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "handover_manifests_logisticsPartner_idx" ON "handover_manifests"("logisticsPartner");

-- CreateIndex
CREATE INDEX "handover_manifests_createdAt_idx" ON "handover_manifests"("createdAt");

-- CreateIndex
CREATE INDEX "return_orders_tradeType_idx" ON "return_orders"("tradeType");

-- CreateIndex
CREATE INDEX "return_orders_handoverManifestId_idx" ON "return_orders"("handoverManifestId");

-- AddForeignKey
ALTER TABLE "handover_manifests" ADD CONSTRAINT "handover_manifests_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_orders" ADD CONSTRAINT "return_orders_handoverManifestId_fkey" FOREIGN KEY ("handoverManifestId") REFERENCES "handover_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
