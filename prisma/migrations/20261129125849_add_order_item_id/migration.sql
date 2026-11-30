-- AlterTable
ALTER TABLE "master_rma_orders" ADD COLUMN     "orderItemId" TEXT;

-- AlterTable
ALTER TABLE "return_orders" ADD COLUMN     "orderItemId" TEXT;
