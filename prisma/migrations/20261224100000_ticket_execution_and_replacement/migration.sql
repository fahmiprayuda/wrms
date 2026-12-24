-- AlterEnum
ALTER TYPE "ShipmentType" ADD VALUE 'EXCHANGE_REPLACEMENT';

-- AlterTable
ALTER TABLE "return_items" ADD COLUMN     "previousItemId" TEXT;

-- AlterTable
ALTER TABLE "rl_instructions" ADD COLUMN     "qcDoneAt" TIMESTAMP(3),
ADD COLUMN     "sentToQcAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "return_items_previousItemId_key" ON "return_items"("previousItemId");

