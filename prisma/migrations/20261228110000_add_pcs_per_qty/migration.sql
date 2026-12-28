-- AlterTable
ALTER TABLE "inspection_records" ADD COLUMN     "pcsPerQty" INTEGER,
ADD COLUMN     "physicalPcs" INTEGER;

-- AlterTable
ALTER TABLE "return_items" ADD COLUMN     "pcsPerQty" INTEGER,
ADD COLUMN     "physicalPcs" INTEGER;
