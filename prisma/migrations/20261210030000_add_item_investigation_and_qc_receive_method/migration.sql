-- CreateEnum
CREATE TYPE "InvestigationStatus" AS ENUM ('OPEN', 'PENDING_BAC', 'RESOLVED', 'CLOSED_LOST');

-- CreateEnum
CREATE TYPE "InvestigationRootCause" AS ENUM ('MISSED_HANDOVER', 'QC_INPUT_ERROR', 'NOT_FOUND');

-- CreateEnum
CREATE TYPE "ReceiveMethod" AS ENUM ('SCAN', 'MANUAL');

-- AlterTable
ALTER TABLE "return_orders" ADD COLUMN     "qcReceiveManualReason" TEXT,
ADD COLUMN     "qcReceiveMethod" "ReceiveMethod";

-- AlterTable
ALTER TABLE "return_shipments" ADD COLUMN     "qcReceiveManualReason" TEXT,
ADD COLUMN     "qcReceiveMethod" "ReceiveMethod";

-- CreateTable
CREATE TABLE "item_investigations" (
    "id" TEXT NOT NULL,
    "returnItemId" TEXT NOT NULL,
    "packerManifestId" TEXT,
    "status" "InvestigationStatus" NOT NULL DEFAULT 'OPEN',
    "rootCause" "InvestigationRootCause",
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedById" TEXT NOT NULL,
    "packerNotes" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "resolutionNotes" TEXT,
    "bacNumber" TEXT,
    "bacRecordedAt" TIMESTAMP(3),
    "bacRecordedById" TEXT,
    "responsibleUserId" TEXT,
    "responsibleStage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "item_investigations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "item_investigations_returnItemId_idx" ON "item_investigations"("returnItemId");

-- CreateIndex
CREATE INDEX "item_investigations_status_idx" ON "item_investigations"("status");

-- CreateIndex
CREATE INDEX "item_investigations_packerManifestId_idx" ON "item_investigations"("packerManifestId");

-- AddForeignKey
ALTER TABLE "item_investigations" ADD CONSTRAINT "item_investigations_returnItemId_fkey" FOREIGN KEY ("returnItemId") REFERENCES "return_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_investigations" ADD CONSTRAINT "item_investigations_packerManifestId_fkey" FOREIGN KEY ("packerManifestId") REFERENCES "packer_handover_manifests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_investigations" ADD CONSTRAINT "item_investigations_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_investigations" ADD CONSTRAINT "item_investigations_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_investigations" ADD CONSTRAINT "item_investigations_bacRecordedById_fkey" FOREIGN KEY ("bacRecordedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_investigations" ADD CONSTRAINT "item_investigations_responsibleUserId_fkey" FOREIGN KEY ("responsibleUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
