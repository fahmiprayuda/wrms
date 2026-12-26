-- AlterTable
ALTER TABLE "inspection_records" ADD COLUMN     "serialNumbers" TEXT[] DEFAULT ARRAY[]::TEXT[];
