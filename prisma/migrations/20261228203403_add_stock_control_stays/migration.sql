-- CreateEnum
CREATE TYPE "StockControlExit" AS ENUM ('SEND_TO_MERCHANT', 'SEND_TO_CUSTOMER', 'SEND_TO_SERVICE_CENTER', 'EXCHANGE_SUPPLIER', 'SEND_TO_WAREHOUSE_IR', 'RE_QC', 'RELOCATION', 'LOST');

-- CreateTable
CREATE TABLE "stock_control_stays" (
    "id" TEXT NOT NULL,
    "returnItemId" TEXT NOT NULL,
    "activeKey" TEXT,
    "quantity" INTEGER NOT NULL,
    "pcsPerQty" INTEGER,
    "physicalPcs" INTEGER,
    "binCode" TEXT,
    "binType" "BinType",
    "enteredAt" TIMESTAMP(3) NOT NULL,
    "picInId" TEXT,
    "exitedAt" TIMESTAMP(3),
    "picOutId" TEXT,
    "exitReason" "StockControlExit",
    "exitDetail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_control_stays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_control_stays_activeKey_key" ON "stock_control_stays"("activeKey");

-- CreateIndex
CREATE INDEX "stock_control_stays_returnItemId_idx" ON "stock_control_stays"("returnItemId");

-- CreateIndex
CREATE INDEX "stock_control_stays_enteredAt_idx" ON "stock_control_stays"("enteredAt");

-- CreateIndex
CREATE INDEX "stock_control_stays_exitedAt_idx" ON "stock_control_stays"("exitedAt");

-- AddForeignKey
ALTER TABLE "stock_control_stays" ADD CONSTRAINT "stock_control_stays_returnItemId_fkey" FOREIGN KEY ("returnItemId") REFERENCES "return_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_control_stays" ADD CONSTRAINT "stock_control_stays_picInId_fkey" FOREIGN KEY ("picInId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_control_stays" ADD CONSTRAINT "stock_control_stays_picOutId_fkey" FOREIGN KEY ("picOutId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
