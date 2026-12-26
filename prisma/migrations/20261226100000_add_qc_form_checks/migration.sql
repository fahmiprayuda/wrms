-- CreateEnum
CREATE TYPE "GoodsType" AS ENUM ('CG', 'NCG');

-- CreateEnum
CREATE TYPE "FunctionCheck" AS ENUM ('NORMAL', 'FAULTY', 'NOT_TESTED');

-- AlterEnum
ALTER TYPE "DispositionType" ADD VALUE 'STORED';

-- AlterEnum
ALTER TYPE "BinType" ADD VALUE 'BKP';
ALTER TYPE "BinType" ADD VALUE 'MP_INTERNATIONAL';

-- AlterTable
ALTER TABLE "inspection_records" ADD COLUMN     "functionCheck" "FunctionCheck",
ADD COLUMN     "goodsType" "GoodsType",
ADD COLUMN     "isComplete" BOOLEAN,
ADD COLUMN     "itemDamaged" BOOLEAN,
ADD COLUMN     "matchesSystem" BOOLEAN,
ADD COLUMN     "physicalQuantity" INTEGER,
ADD COLUMN     "systemQuantity" INTEGER;
