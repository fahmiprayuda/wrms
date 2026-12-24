-- AlterTable
ALTER TABLE "return_items" ADD COLUMN     "outboundAwb" TEXT;

-- CreateTable
CREATE TABLE "kolis" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "weightKg" DOUBLE PRECISION,
    "weighedById" TEXT,
    "weighedAt" TIMESTAMP(3),
    "courierManifestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kolis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courier_handover_manifests" (
    "id" TEXT NOT NULL,
    "manifestNumber" TEXT NOT NULL,
    "logisticsPartner" TEXT NOT NULL,
    "courierName" TEXT NOT NULL,
    "handedOverById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "courier_handover_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "kolis_code_key" ON "kolis"("code");

-- CreateIndex
CREATE INDEX "kolis_courierManifestId_idx" ON "kolis"("courierManifestId");

-- CreateIndex
CREATE UNIQUE INDEX "courier_handover_manifests_manifestNumber_key" ON "courier_handover_manifests"("manifestNumber");

-- CreateIndex
CREATE INDEX "courier_handover_manifests_createdAt_idx" ON "courier_handover_manifests"("createdAt");

-- CreateIndex
CREATE INDEX "return_items_packageCode_idx" ON "return_items"("packageCode");

-- Backfill: box yang sudah ada dibuatkan data koli (berat menyusul) sebelum FK dipasang.
INSERT INTO "kolis" ("id", "code", "createdAt", "updatedAt")
SELECT 'koli_' || md5("packageCode"), "packageCode", COALESCE(MIN("packedAt"), NOW()), NOW()
FROM "return_items"
WHERE "packageCode" IS NOT NULL
GROUP BY "packageCode";

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_packageCode_fkey" FOREIGN KEY ("packageCode") REFERENCES "kolis"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kolis" ADD CONSTRAINT "kolis_weighedById_fkey" FOREIGN KEY ("weighedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kolis" ADD CONSTRAINT "kolis_courierManifestId_fkey" FOREIGN KEY ("courierManifestId") REFERENCES "courier_handover_manifests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courier_handover_manifests" ADD CONSTRAINT "courier_handover_manifests_handedOverById_fkey" FOREIGN KEY ("handedOverById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

