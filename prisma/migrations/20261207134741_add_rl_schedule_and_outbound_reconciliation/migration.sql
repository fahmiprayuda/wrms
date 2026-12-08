-- CreateEnum
CREATE TYPE "ScValidationStatus" AS ENUM ('PENDING', 'MATCHED', 'DISCREPANCY', 'RESOLVED');

-- CreateEnum
CREATE TYPE "OutboundDestinationType" AS ENUM ('MERCHANT', 'CUSTOMER', 'SUPPLIER', 'SERVICE_CENTER');

-- CreateEnum
CREATE TYPE "OutboundReconciliationStatus" AS ENUM ('NOT_APPLICABLE', 'PENDING_SCHEDULE_CHECK', 'MATCHED', 'HOLD_UNSCHEDULED', 'HOLD_MISMATCH', 'RELEASED');

-- AlterTable
ALTER TABLE "return_items" ADD COLUMN     "outboundHoldAt" TIMESTAMP(3),
ADD COLUMN     "outboundHoldReason" TEXT,
ADD COLUMN     "outboundReconciliationStatus" "OutboundReconciliationStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
ADD COLUMN     "outboundReleasedAt" TIMESTAMP(3),
ADD COLUMN     "outboundReleasedById" TEXT;

-- AlterTable
ALTER TABLE "return_orders" ADD COLUMN     "scActualQty" INTEGER,
ADD COLUMN     "scActualWeightKg" DOUBLE PRECISION,
ADD COLUMN     "scDiscrepancyNotes" TEXT,
ADD COLUMN     "scResolvedAt" TIMESTAMP(3),
ADD COLUMN     "scResolvedById" TEXT,
ADD COLUMN     "scValidatedAt" TIMESTAMP(3),
ADD COLUMN     "scValidatedById" TEXT,
ADD COLUMN     "scValidationStatus" "ScValidationStatus" NOT NULL DEFAULT 'PENDING';

-- AlterTable
ALTER TABLE "return_shipments" ADD COLUMN     "scActualQty" INTEGER,
ADD COLUMN     "scActualWeightKg" DOUBLE PRECISION,
ADD COLUMN     "scDiscrepancyNotes" TEXT,
ADD COLUMN     "scResolvedAt" TIMESTAMP(3),
ADD COLUMN     "scResolvedById" TEXT,
ADD COLUMN     "scValidatedAt" TIMESTAMP(3),
ADD COLUMN     "scValidatedById" TEXT,
ADD COLUMN     "scValidationStatus" "ScValidationStatus" NOT NULL DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE "outbound_schedules" (
    "id" TEXT NOT NULL,
    "returnItemId" TEXT NOT NULL,
    "scheduledDate" TIMESTAMP(3) NOT NULL,
    "destinationType" "OutboundDestinationType" NOT NULL,
    "destinationName" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outbound_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "outbound_schedules_returnItemId_key" ON "outbound_schedules"("returnItemId");

-- CreateIndex
CREATE INDEX "outbound_schedules_scheduledDate_idx" ON "outbound_schedules"("scheduledDate");

-- CreateIndex
CREATE INDEX "outbound_schedules_destinationType_idx" ON "outbound_schedules"("destinationType");

-- CreateIndex
CREATE INDEX "return_items_outboundReconciliationStatus_idx" ON "return_items"("outboundReconciliationStatus");

-- CreateIndex
CREATE INDEX "return_orders_scValidationStatus_idx" ON "return_orders"("scValidationStatus");

-- CreateIndex
CREATE INDEX "return_shipments_scValidationStatus_idx" ON "return_shipments"("scValidationStatus");

-- AddForeignKey
ALTER TABLE "return_orders" ADD CONSTRAINT "return_orders_scValidatedById_fkey" FOREIGN KEY ("scValidatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_orders" ADD CONSTRAINT "return_orders_scResolvedById_fkey" FOREIGN KEY ("scResolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_scValidatedById_fkey" FOREIGN KEY ("scValidatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_scResolvedById_fkey" FOREIGN KEY ("scResolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_outboundReleasedById_fkey" FOREIGN KEY ("outboundReleasedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_schedules" ADD CONSTRAINT "outbound_schedules_returnItemId_fkey" FOREIGN KEY ("returnItemId") REFERENCES "return_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_schedules" ADD CONSTRAINT "outbound_schedules_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
