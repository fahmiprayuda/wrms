-- AlterTable
ALTER TABLE "item_investigations" ADD COLUMN     "returnShipmentId" TEXT,
ALTER COLUMN "returnItemId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "item_investigations_returnShipmentId_idx" ON "item_investigations"("returnShipmentId");

-- AddForeignKey
ALTER TABLE "item_investigations" ADD CONSTRAINT "item_investigations_returnShipmentId_fkey" FOREIGN KEY ("returnShipmentId") REFERENCES "return_shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Kasus menunjuk ke barang (Packer) atau ke kedatangan paket (QC), tepat satu.
ALTER TABLE "item_investigations" ADD CONSTRAINT "item_investigations_subject_check" CHECK (num_nonnulls("returnItemId", "returnShipmentId") = 1);
