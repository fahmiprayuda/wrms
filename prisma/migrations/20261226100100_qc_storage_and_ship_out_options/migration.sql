-- Migrasi terpisah: nilai enum baru belum bisa dipakai di transaksi yang menambahkannya.

-- Tindak lanjut barang yang disimpan ditentukan tiket RL. Opsinya dinonaktifkan, bukan dihapus,
-- supaya hasil QC lama tetap bisa difilter. Dua tujuan ke Packer selalu aktif karena tidak lagi diatur Super Admin.
UPDATE "qc_config_options"
SET "isActive" = "code" IN ('RETURN_TO_MP', 'RETURN_TO_CUSTOMER'), "updatedAt" = CURRENT_TIMESTAMP
WHERE "optionType" = 'ACTION';

-- Label dan keterangan yang sudah diubah Super Admin dibiarkan.
UPDATE "qc_config_options" SET "label" = 'Send MP', "updatedAt" = CURRENT_TIMESTAMP
WHERE "optionType" = 'ACTION' AND "code" = 'RETURN_TO_MP' AND "label" = 'Kembali ke MP';
UPDATE "qc_config_options" SET "label" = 'Send Cust', "updatedAt" = CURRENT_TIMESTAMP
WHERE "optionType" = 'ACTION' AND "code" = 'RETURN_TO_CUSTOMER' AND "label" = 'Kembali ke Customer';

UPDATE "qc_config_options" o SET "description" = d."new", "updatedAt" = CURRENT_TIMESTAMP
FROM (VALUES
  ('NOT_MATCH', 'Barang aktual tidak sesuai dengan yang dipesan', 'Tidak sesuai pesanan: qty kurang/lebih, beda ukuran, beda warna'),
  ('KEEP_LOG', 'Barang damage — arah keputusan klaim logistik / destroy', 'Barang rusak, CG maupun NCG'),
  ('KEEP_WH', 'Barang milik gudang & akan dikembalikan ke WH', 'Barang milik WH, akan dikembalikan ke WH'),
  ('KEEP_PO', 'Produk merchant / PO seller — DIAM di storage dulu, baru keluar kalau ada request penurunan dari RL (bukan ship-out langsung)', 'Barang merchant yang masih bagus')
) AS d("code", "old", "new")
WHERE o."optionType" = 'CATEGORY' AND o."code" = d."code" AND o."description" = d."old";

INSERT INTO "qc_config_options" ("id", "optionType", "code", "label", "description", "defaultBinType", "sortOrder", "updatedAt")
VALUES
  (gen_random_uuid()::text, 'CATEGORY', 'BKP', 'BKP', 'Barang kembali pulang: sudah dikirim ke merchant/customer lalu balik lagi', 'BKP', 5, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'CATEGORY', 'MP_INTERNATIONAL', 'MP International', 'Dikumpulkan dulu sampai dijadwalkan RL', 'MP_INTERNATIONAL', 6, CURRENT_TIMESTAMP)
ON CONFLICT ("optionType", "code") DO NOTHING;
