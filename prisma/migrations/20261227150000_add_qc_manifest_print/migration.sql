-- Status cetak surat jalan Inbound → QC. Manifest lama tetap false supaya tidak memunculkan notifikasi.
-- AlterTable
ALTER TABLE "qc_handover_manifests" ADD COLUMN     "needsPrint" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "printedAt" TIMESTAMP(3),
ADD COLUMN     "printedById" TEXT;

-- AddForeignKey
ALTER TABLE "qc_handover_manifests" ADD CONSTRAINT "qc_handover_manifests_printedById_fkey" FOREIGN KEY ("printedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
