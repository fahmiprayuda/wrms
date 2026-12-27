-- Kode bin Keep PO mengikuti label rak: PO-01-01-01 menjadi KPO-01-01-01. Isi bin tidak berubah.
UPDATE "inventory_bins" SET "code" = 'K' || "code" WHERE "binType" = 'KEEP_PO' AND "code" LIKE 'PO-%';

-- Bin tidak lagi punya batas kapasitas.
ALTER TABLE "inventory_bins" DROP COLUMN "capacity";
