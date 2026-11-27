-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('SUPER_ADMIN', 'WAREHOUSE_LEAD', 'QC_INSPECTOR', 'OPERATOR');

-- CreateEnum
CREATE TYPE "ItemOwnership" AS ENUM ('FIRST_PARTY', 'MERCHANT', 'FBB');

-- CreateEnum
CREATE TYPE "RmaStatus" AS ENUM ('RECEIVED', 'UNBOXED', 'UNDER_INSPECTION', 'GRADED', 'DISPOSITION_PENDING', 'SETTLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InspectionGrade" AS ENUM ('GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D');

-- CreateEnum
CREATE TYPE "DispositionType" AS ENUM ('RESTOCK', 'CLEARANCE_SALE', 'RETURN_TO_MERCHANT', 'QUARANTINE', 'SCRAP');

-- CreateEnum
CREATE TYPE "BinType" AS ENUM ('INBOUND_STAGING', 'QC_AREA', 'RESTOCK', 'CLEARANCE', 'QUARANTINE', 'SCRAP', 'MERCHANT_RETURN');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_orders" (
    "id" TEXT NOT NULL,
    "rmaNumber" TEXT NOT NULL,
    "trackingNumber" TEXT NOT NULL,
    "courierName" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "senderContact" TEXT NOT NULL,
    "notes" TEXT,
    "status" "RmaStatus" NOT NULL DEFAULT 'RECEIVED',
    "receivedById" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "return_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_items" (
    "id" TEXT NOT NULL,
    "returnOrderId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "ownershipType" "ItemOwnership" NOT NULL,
    "merchantName" TEXT,
    "conditionNotes" TEXT,
    "currentBinId" TEXT,
    "currentGrade" "InspectionGrade",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "return_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_records" (
    "id" TEXT NOT NULL,
    "returnItemId" TEXT NOT NULL,
    "inspectorId" TEXT NOT NULL,
    "grade" "InspectionGrade" NOT NULL,
    "physicalCondition" TEXT NOT NULL,
    "sealIntact" BOOLEAN NOT NULL,
    "matchesDescription" BOOLEAN NOT NULL,
    "photoUrls" TEXT[],
    "notes" TEXT,
    "inspectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inspection_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disposition_actions" (
    "id" TEXT NOT NULL,
    "returnItemId" TEXT NOT NULL,
    "actionType" "DispositionType" NOT NULL,
    "performedById" TEXT NOT NULL,
    "destinationBinId" TEXT,
    "merchantDispatchTrackingNumber" TEXT,
    "notes" TEXT,
    "executedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "disposition_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_bins" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "binType" "BinType" NOT NULL,
    "capacity" INTEGER NOT NULL,
    "currentOccupancy" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_bins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previousState" JSONB,
    "newState" JSONB,
    "performedById" TEXT NOT NULL,
    "ipAddress" TEXT,
    "performedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "return_orders_rmaNumber_key" ON "return_orders"("rmaNumber");

-- CreateIndex
CREATE INDEX "return_orders_status_idx" ON "return_orders"("status");

-- CreateIndex
CREATE INDEX "return_orders_rmaNumber_idx" ON "return_orders"("rmaNumber");

-- CreateIndex
CREATE INDEX "return_orders_trackingNumber_idx" ON "return_orders"("trackingNumber");

-- CreateIndex
CREATE INDEX "return_items_returnOrderId_idx" ON "return_items"("returnOrderId");

-- CreateIndex
CREATE INDEX "return_items_sku_idx" ON "return_items"("sku");

-- CreateIndex
CREATE INDEX "return_items_currentBinId_idx" ON "return_items"("currentBinId");

-- CreateIndex
CREATE INDEX "inspection_records_returnItemId_idx" ON "inspection_records"("returnItemId");

-- CreateIndex
CREATE INDEX "inspection_records_inspectorId_idx" ON "inspection_records"("inspectorId");

-- CreateIndex
CREATE INDEX "inspection_records_grade_idx" ON "inspection_records"("grade");

-- CreateIndex
CREATE INDEX "disposition_actions_returnItemId_idx" ON "disposition_actions"("returnItemId");

-- CreateIndex
CREATE INDEX "disposition_actions_actionType_idx" ON "disposition_actions"("actionType");

-- CreateIndex
CREATE INDEX "disposition_actions_performedById_idx" ON "disposition_actions"("performedById");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_bins_code_key" ON "inventory_bins"("code");

-- CreateIndex
CREATE INDEX "inventory_bins_binType_idx" ON "inventory_bins"("binType");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_idx" ON "audit_logs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "audit_logs_performedById_idx" ON "audit_logs"("performedById");

-- CreateIndex
CREATE INDEX "audit_logs_performedAt_idx" ON "audit_logs"("performedAt");

-- AddForeignKey
ALTER TABLE "return_orders" ADD CONSTRAINT "return_orders_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_returnOrderId_fkey" FOREIGN KEY ("returnOrderId") REFERENCES "return_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_currentBinId_fkey" FOREIGN KEY ("currentBinId") REFERENCES "inventory_bins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_records" ADD CONSTRAINT "inspection_records_returnItemId_fkey" FOREIGN KEY ("returnItemId") REFERENCES "return_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_records" ADD CONSTRAINT "inspection_records_inspectorId_fkey" FOREIGN KEY ("inspectorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disposition_actions" ADD CONSTRAINT "disposition_actions_returnItemId_fkey" FOREIGN KEY ("returnItemId") REFERENCES "return_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disposition_actions" ADD CONSTRAINT "disposition_actions_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disposition_actions" ADD CONSTRAINT "disposition_actions_destinationBinId_fkey" FOREIGN KEY ("destinationBinId") REFERENCES "inventory_bins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
