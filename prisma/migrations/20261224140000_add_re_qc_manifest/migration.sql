-- CreateEnum
CREATE TYPE "ReQcDirection" AS ENUM ('SC_TO_QC', 'QC_TO_SC');

-- AlterTable
ALTER TABLE "rl_instructions" ADD COLUMN     "reQcReturnManifestId" TEXT,
ADD COLUMN     "reQcSentManifestId" TEXT;

-- CreateTable
CREATE TABLE "re_qc_manifests" (
    "id" TEXT NOT NULL,
    "manifestNumber" TEXT NOT NULL,
    "direction" "ReQcDirection" NOT NULL,
    "handedOverById" TEXT NOT NULL,
    "receivedById" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "re_qc_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "re_qc_manifests_manifestNumber_key" ON "re_qc_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "re_qc_manifests_createdAt_idx" ON "re_qc_manifests"("createdAt");

-- AddForeignKey
ALTER TABLE "rl_instructions" ADD CONSTRAINT "rl_instructions_reQcSentManifestId_fkey" FOREIGN KEY ("reQcSentManifestId") REFERENCES "re_qc_manifests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_instructions" ADD CONSTRAINT "rl_instructions_reQcReturnManifestId_fkey" FOREIGN KEY ("reQcReturnManifestId") REFERENCES "re_qc_manifests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_qc_manifests" ADD CONSTRAINT "re_qc_manifests_handedOverById_fkey" FOREIGN KEY ("handedOverById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_qc_manifests" ADD CONSTRAINT "re_qc_manifests_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

