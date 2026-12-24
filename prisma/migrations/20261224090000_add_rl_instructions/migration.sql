-- CreateEnum
CREATE TYPE "InstructionType" AS ENUM ('SEND_TO_MERCHANT', 'SEND_TO_CUSTOMER', 'SEND_TO_SERVICE_CENTER', 'EXCHANGE_SUPPLIER', 'SEND_TO_WAREHOUSE_IR', 'RE_QC', 'RELOCATION');

-- CreateEnum
CREATE TYPE "InstructionStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'DONE', 'REJECTED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE 'REVERSE_LOGISTIC';

-- CreateTable
CREATE TABLE "rl_instructions" (
    "id" TEXT NOT NULL,
    "ticketNumber" TEXT NOT NULL,
    "returnItemId" TEXT NOT NULL,
    "activeKey" TEXT,
    "type" "InstructionType" NOT NULL,
    "status" "InstructionStatus" NOT NULL DEFAULT 'OPEN',
    "destinationName" TEXT,
    "scheduledDate" TIMESTAMP(3),
    "destinationBinId" TEXT,
    "reason" TEXT,
    "logisticsPartner" TEXT,
    "outboundAwb" TEXT,
    "createdById" TEXT NOT NULL,
    "handledById" TEXT,
    "handledAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rl_instructions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rl_instructions_ticketNumber_key" ON "rl_instructions"("ticketNumber");

-- CreateIndex
CREATE UNIQUE INDEX "rl_instructions_activeKey_key" ON "rl_instructions"("activeKey");

-- CreateIndex
CREATE INDEX "rl_instructions_returnItemId_idx" ON "rl_instructions"("returnItemId");

-- CreateIndex
CREATE INDEX "rl_instructions_status_idx" ON "rl_instructions"("status");

-- CreateIndex
CREATE INDEX "rl_instructions_type_idx" ON "rl_instructions"("type");

-- AddForeignKey
ALTER TABLE "rl_instructions" ADD CONSTRAINT "rl_instructions_returnItemId_fkey" FOREIGN KEY ("returnItemId") REFERENCES "return_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_instructions" ADD CONSTRAINT "rl_instructions_destinationBinId_fkey" FOREIGN KEY ("destinationBinId") REFERENCES "inventory_bins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_instructions" ADD CONSTRAINT "rl_instructions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_instructions" ADD CONSTRAINT "rl_instructions_handledById_fkey" FOREIGN KEY ("handledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_instructions" ADD CONSTRAINT "rl_instructions_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Pindahkan Jadwal RL lama menjadi tiket. Barang yang sudah dilepas Outbound dianggap DONE.
INSERT INTO "rl_instructions" (
    "id", "ticketNumber", "returnItemId", "activeKey", "type", "status",
    "destinationName", "scheduledDate", "reason", "createdById", "closedAt", "createdAt", "updatedAt"
)
SELECT
    s."id",
    'TKT-' || to_char(s."createdAt" + interval '7 hours', 'YYYYMMDD') || '-' || upper(right(s."id", 6)),
    s."returnItemId",
    CASE WHEN i."outboundReleasedAt" IS NULL THEN s."returnItemId" END,
    (CASE s."destinationType"::text
        WHEN 'MERCHANT' THEN 'SEND_TO_MERCHANT'
        WHEN 'CUSTOMER' THEN 'SEND_TO_CUSTOMER'
        WHEN 'SERVICE_CENTER' THEN 'SEND_TO_SERVICE_CENTER'
        ELSE 'EXCHANGE_SUPPLIER'
    END)::"InstructionType",
    (CASE WHEN i."outboundReleasedAt" IS NULL THEN 'OPEN' ELSE 'DONE' END)::"InstructionStatus",
    s."destinationName",
    s."scheduledDate",
    s."notes",
    s."createdById",
    i."outboundReleasedAt",
    s."createdAt",
    s."updatedAt"
FROM "outbound_schedules" s
JOIN "return_items" i ON i."id" = s."returnItemId";

-- DropForeignKey
ALTER TABLE "outbound_schedules" DROP CONSTRAINT "outbound_schedules_createdById_fkey";

-- DropForeignKey
ALTER TABLE "outbound_schedules" DROP CONSTRAINT "outbound_schedules_returnItemId_fkey";

-- DropTable
DROP TABLE "outbound_schedules";
