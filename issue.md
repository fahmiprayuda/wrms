# 🎯 ISSUE: Modul Serah Terima QC → Stock Control (Timbang Berat kg + Manifest) & Putaway Storage

**Tanggal:** 1 Desember 2026  
**Label:** `enhancement`, `qc-inspection`, `stock-control`, `storage`, `manifest`  
**Prioritas:** High

---

## 📋 Ringkasan Masalah & Tujuan

Setelah tim QC selesai memeriksa barang (`GRADED`), barang perlu diserahkan ke tim **Stock Control (SC)** untuk disimpan ke lokasi storage (Bin). Di operasional gudang, proses serah terima ini melibatkan:
1. **Anak QC & Anak Stock Control (SC)** melakukan serah terima bersama di meja QC.
2. **Penimbangan Berat Aktual (kg)** — anak SC menimbang barang & anak QC menginput beratnya per RMA/paket untuk bukti audit investigasi jika terjadi selisih/kehilangan.
3. **Repeat** scan + input berat sampai seluruh barang selesai ditimbang, pilih petugas SC penerima dari dropdown, lalu submit manifest serah terima (`SC-MNF-YYYYMMDD-XXXX`).
4. **Stock Control** menerima manifest masuk dan menginput lokasi **Storage (Bin)** pada tahap putaway.

---

## 🛠️ Rincian Implementasi

### 1. Prisma Schema & Migrasi (`prisma/schema.prisma`)
- Menambahkan model `WarehouseHandoverManifest` (`warehouse_handover_manifests`) dengan `manifestNumber` (`SC-MNF-YYYYMMDD-XXXX`), `totalPackages`, `totalWeightKg`, `handedOverById`, `receivedByScId`, `receivedByScName`, dan `scConfirmedAt`.
- Menambahkan `weightKg` serta relasi `warehouseHandover*` / `warehouseReceived*` pada `ReturnShipment` dan `ReturnOrder` (migrasi `20261130165537_add_warehouse_handover_manifest`).

### 2. Backend Service & API
- [`src/services/warehouse-handover-service.ts`](src/services/warehouse-handover-service.ts):
  - `getReadyForScHandover()`: mengambil paket selesai QC yang belum diserahkan ke Stock Control.
  - `getWarehouseManifests()`: mengambil daftar manifest `SC-MNF-...` beserta detail paket & beratnya.
  - `getWarehouseStaff()`: mengambil daftar user aktif untuk dropdown Petugas Stock Control penerima.
  - `createScHandoverManifest()`: membuat manifest `SC-MNF-...`, menyimpan `weightKg` per paket, serta mencatat `AuditLog` (`HANDOVER_TO_STOCK_CONTROL`).
  - `confirmScReceipt()`: mencatat konfirmasi terima barang oleh Stock Control (`warehouseReceivedAt`, `warehouseReceivedById`, `scConfirmedAt`).
- API Endpoints:
  - [`src/app/api/warehouse-handover/route.ts`](src/app/api/warehouse-handover/route.ts) (`GET` & `POST`)
  - [`src/app/api/warehouse-handover/receive/route.ts`](src/app/api/warehouse-handover/receive/route.ts) (`POST`)

### 3. Page Baru `/qc-handover` & Navigasi Sidebar
- [`src/components/layout/sidebar.tsx`](src/components/layout/sidebar.tsx): menambahkan menu **Handover QC → SC** (`/qc-handover`) dan memperbarui label `/disposition` menjadi **Stock Control & Storage**.
- [`src/app/(dashboard)/qc-handover/page.tsx`](src/app/(dashboard)/qc-handover/page.tsx) & [`src/components/warehouse-handover/qc-handover-client-view.tsx`](src/components/warehouse-handover/qc-handover-client-view.tsx):
  - Tab **Meja Timbang & Serah Terima**: scan RMA/Resi → input berat (`kg`) → ulangi sampai semua barang masuk sesi → pilih Petugas Stock Control dari dropdown → submit manifest `SC-MNF-...`.
  - Tab **Riwayat Manifest QC → SC**: daftar manifest beserta total berat (kg) dan status penerimaan SC.

### 4. Halaman Stock Control & Putaway Storage (`/disposition`) & Timeline RMA (`/rma/[rmaNumber]`)
- [`src/app/(dashboard)/disposition/page.tsx`](src/app/(dashboard)/disposition/page.tsx) & [`src/components/disposition/disposition-client-view.tsx`](src/components/disposition/disposition-client-view.tsx): menampilkan panel **Manifest Serah Terima Masuk dari QC** untuk konfirmasi terima Stock Control dan menampilkan berat (`kg`) di tabel putaway bin.
- [`src/app/(dashboard)/rma/[rmaNumber]/page.tsx`](src/app/(dashboard)/rma/[rmaNumber]/page.tsx) & [`src/components/rma/rma-detail-client-view.tsx`](src/components/rma/rma-detail-client-view.tsx): menampilkan checkpoint **Diserahkan ke Stock Control** (berat `kg`, QC → SC, `SC-MNF-...`) dan **Diterima Stock Control** di Timeline RMA.

---

## ✅ Checklist Verifikasi
- [x] Migrasi Prisma `20261130165537_add_warehouse_handover_manifest` berhasil dijalankan.
- [x] `npx tsc --noEmit` lulus tanpa error (`exit code 0`).
- [x] `npx vitest run` lulus semua (**11 test files, 154 tests passed**).
