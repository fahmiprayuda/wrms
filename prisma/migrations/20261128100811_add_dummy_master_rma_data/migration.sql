-- CreateTable
CREATE TABLE "master_rma_orders" (
    "id" TEXT NOT NULL,
    "rmaNumber" TEXT NOT NULL,
    "trackingNumber" TEXT NOT NULL,
    "courierName" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "senderContact" TEXT NOT NULL,
    "tradeType" "TradeType" NOT NULL DEFAULT 'TD',
    "expectedKoli" INTEGER NOT NULL DEFAULT 1,
    "returnReason" TEXT,
    "warehouseCode" TEXT NOT NULL DEFAULT 'WH-JKT-01',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "master_rma_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "master_rma_items" (
    "id" TEXT NOT NULL,
    "masterOrderId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "tradeType" "TradeType" NOT NULL DEFAULT 'TD',
    "ownershipType" "ItemOwnership" NOT NULL DEFAULT 'FIRST_PARTY',
    "merchantName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "master_rma_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "master_rma_orders_rmaNumber_key" ON "master_rma_orders"("rmaNumber");

-- CreateIndex
CREATE UNIQUE INDEX "master_rma_orders_trackingNumber_key" ON "master_rma_orders"("trackingNumber");

-- CreateIndex
CREATE INDEX "master_rma_orders_rmaNumber_idx" ON "master_rma_orders"("rmaNumber");

-- CreateIndex
CREATE INDEX "master_rma_orders_trackingNumber_idx" ON "master_rma_orders"("trackingNumber");

-- CreateIndex
CREATE INDEX "master_rma_orders_tradeType_idx" ON "master_rma_orders"("tradeType");

-- CreateIndex
CREATE INDEX "master_rma_orders_courierName_idx" ON "master_rma_orders"("courierName");

-- CreateIndex
CREATE INDEX "master_rma_items_masterOrderId_idx" ON "master_rma_items"("masterOrderId");

-- CreateIndex
CREATE INDEX "master_rma_items_sku_idx" ON "master_rma_items"("sku");

-- AddForeignKey
ALTER TABLE "master_rma_items" ADD CONSTRAINT "master_rma_items_masterOrderId_fkey" FOREIGN KEY ("masterOrderId") REFERENCES "master_rma_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
