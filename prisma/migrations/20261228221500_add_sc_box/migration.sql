-- AlterTable
ALTER TABLE "return_items" ADD COLUMN "scBoxId" TEXT;

-- CreateIndex
CREATE INDEX "return_items_scBoxId_idx" ON "return_items"("scBoxId");
