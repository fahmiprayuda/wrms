/*
  Warnings:

  - A unique constraint covering the columns `[binType,zone,rack,level]` on the table `inventory_bins` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "BinType" ADD VALUE 'NOT_MATCH';
ALTER TYPE "BinType" ADD VALUE 'KEEP_LOG';
ALTER TYPE "BinType" ADD VALUE 'KEEP_WH';
ALTER TYPE "BinType" ADD VALUE 'KEEP_PO';

-- AlterTable
ALTER TABLE "inventory_bins" ADD COLUMN     "level" INTEGER,
ADD COLUMN     "rack" INTEGER,
ADD COLUMN     "zone" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "inventory_bins_binType_zone_rack_level_key" ON "inventory_bins"("binType", "zone", "rack", "level");
