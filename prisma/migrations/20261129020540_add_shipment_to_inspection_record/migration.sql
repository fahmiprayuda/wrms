-- AlterTable
ALTER TABLE "inspection_records" ADD COLUMN     "shipmentId" TEXT;

-- CreateIndex
CREATE INDEX "inspection_records_shipmentId_idx" ON "inspection_records"("shipmentId");

-- AddForeignKey
ALTER TABLE "inspection_records" ADD CONSTRAINT "inspection_records_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "return_shipments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
