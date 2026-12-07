-- CreateEnum
CREATE TYPE "PackingStatus" AS ENUM ('NOT_APPLICABLE', 'PENDING_PACKING', 'READY_TO_PACK', 'PACKED', 'HANDED_TO_OUTBOUND');

-- AlterEnum
ALTER TYPE "BinType" ADD VALUE 'OUTBOUND_STAGING';

-- AlterEnum
ALTER TYPE "DispositionType" ADD VALUE 'RETURN_TO_CUSTOMER';

-- AlterTable
ALTER TABLE "return_items" ADD COLUMN     "outboundHandoverAt" TIMESTAMP(3),
ADD COLUMN     "outboundHandoverManifestId" TEXT,
ADD COLUMN     "packageCode" TEXT,
ADD COLUMN     "packedAt" TIMESTAMP(3),
ADD COLUMN     "packedById" TEXT,
ADD COLUMN     "packerHandoverAt" TIMESTAMP(3),
ADD COLUMN     "packerHandoverManifestId" TEXT,
ADD COLUMN     "packerReceivedAt" TIMESTAMP(3),
ADD COLUMN     "packerReceivedById" TEXT,
ADD COLUMN     "packingStatus" "PackingStatus" NOT NULL DEFAULT 'NOT_APPLICABLE';

-- CreateTable
CREATE TABLE "packer_handover_manifests" (
    "id" TEXT NOT NULL,
    "manifestNumber" TEXT NOT NULL,
    "totalItems" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "handedOverById" TEXT NOT NULL,
    "receivedByPackerId" TEXT,
    "receivedByPackerName" TEXT,
    "packerConfirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "packer_handover_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbound_handover_manifests" (
    "id" TEXT NOT NULL,
    "manifestNumber" TEXT NOT NULL,
    "totalPackages" INTEGER NOT NULL DEFAULT 0,
    "totalItems" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "handedOverById" TEXT NOT NULL,
    "receivedByOutboundId" TEXT,
    "receivedByOutboundName" TEXT,
    "outboundConfirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outbound_handover_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "packer_handover_manifests_manifestNumber_key" ON "packer_handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "packer_handover_manifests_manifestNumber_idx" ON "packer_handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "packer_handover_manifests_createdAt_idx" ON "packer_handover_manifests"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "outbound_handover_manifests_manifestNumber_key" ON "outbound_handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "outbound_handover_manifests_manifestNumber_idx" ON "outbound_handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "outbound_handover_manifests_createdAt_idx" ON "outbound_handover_manifests"("createdAt");

-- CreateIndex
CREATE INDEX "return_items_packingStatus_idx" ON "return_items"("packingStatus");

-- CreateIndex
CREATE INDEX "return_items_packerHandoverManifestId_idx" ON "return_items"("packerHandoverManifestId");

-- CreateIndex
CREATE INDEX "return_items_outboundHandoverManifestId_idx" ON "return_items"("outboundHandoverManifestId");

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_packerHandoverManifestId_fkey" FOREIGN KEY ("packerHandoverManifestId") REFERENCES "packer_handover_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_packerReceivedById_fkey" FOREIGN KEY ("packerReceivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_packedById_fkey" FOREIGN KEY ("packedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_outboundHandoverManifestId_fkey" FOREIGN KEY ("outboundHandoverManifestId") REFERENCES "outbound_handover_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "packer_handover_manifests" ADD CONSTRAINT "packer_handover_manifests_handedOverById_fkey" FOREIGN KEY ("handedOverById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "packer_handover_manifests" ADD CONSTRAINT "packer_handover_manifests_receivedByPackerId_fkey" FOREIGN KEY ("receivedByPackerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_handover_manifests" ADD CONSTRAINT "outbound_handover_manifests_handedOverById_fkey" FOREIGN KEY ("handedOverById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_handover_manifests" ADD CONSTRAINT "outbound_handover_manifests_receivedByOutboundId_fkey" FOREIGN KEY ("receivedByOutboundId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
