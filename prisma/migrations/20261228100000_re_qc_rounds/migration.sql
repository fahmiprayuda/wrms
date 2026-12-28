-- CreateEnum
CREATE TYPE "InvestigationSource" AS ENUM ('PACKER', 'QC', 'PICKING', 'RE_QC');

-- AlterEnum
ALTER TYPE "ShipmentType" ADD VALUE 'RE_QC';

-- DropIndex
DROP INDEX "return_shipments_returnOrderId_shipmentSeq_key";

-- AlterTable
ALTER TABLE "item_investigations" ADD COLUMN     "source" "InvestigationSource" NOT NULL DEFAULT 'PACKER';

-- AlterTable
ALTER TABLE "return_shipments" ADD COLUMN     "reQcSeq" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rlInstructionId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "return_shipments_rlInstructionId_key" ON "return_shipments"("rlInstructionId");

-- CreateIndex
CREATE UNIQUE INDEX "return_shipments_returnOrderId_shipmentSeq_reQcSeq_key" ON "return_shipments"("returnOrderId", "shipmentSeq", "reQcSeq");

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_rlInstructionId_fkey" FOREIGN KEY ("rlInstructionId") REFERENCES "rl_instructions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

