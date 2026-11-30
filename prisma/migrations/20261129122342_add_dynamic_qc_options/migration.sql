-- CreateEnum
CREATE TYPE "QcOptionType" AS ENUM ('CATEGORY', 'ACTION');

-- AlterTable
ALTER TABLE "inspection_records" ADD COLUMN     "qcActionCode" TEXT,
ADD COLUMN     "qcActionLabel" TEXT,
ADD COLUMN     "qcCategoryCode" TEXT,
ADD COLUMN     "qcCategoryLabel" TEXT,
ALTER COLUMN "grade" SET DEFAULT 'GRADE_A';

-- CreateTable
CREATE TABLE "qc_config_options" (
    "id" TEXT NOT NULL,
    "optionType" "QcOptionType" NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "defaultBinType" "BinType",
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qc_config_options_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "qc_config_options_optionType_isActive_idx" ON "qc_config_options"("optionType", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "qc_config_options_optionType_code_key" ON "qc_config_options"("optionType", "code");
