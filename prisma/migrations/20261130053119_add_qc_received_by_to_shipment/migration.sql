-- AlterTable
ALTER TABLE "return_shipments" ADD COLUMN     "qcReceivedAt" TIMESTAMP(3),
ADD COLUMN     "qcReceivedById" TEXT;

-- AddForeignKey
ALTER TABLE "return_orders" ADD CONSTRAINT "return_orders_qcReceivedById_fkey" FOREIGN KEY ("qcReceivedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_qcReceivedById_fkey" FOREIGN KEY ("qcReceivedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
