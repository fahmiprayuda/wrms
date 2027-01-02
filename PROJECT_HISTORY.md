# 📦 WRMS (Warehouse Return Management System) — Project Memory & Architecture Decision Records (ADR)

> Dedicated history and memory log for WRMS, built by **Fahmi** (Mentee) & **Mentor** (Principal Engineer / Software Architect).
> Target: Enterprise-grade Reverse Logistics platform solving real-world warehouse bottlenecks.

---

## 🎯 High-Level Vision & Objectives
1. **Solve Real Reverse Logistics Pain Points**: Transform messy spreadsheet-based return handling into an automated, auditable, high-throughput system.
2. **Enterprise Architecture Showcase**:
   - Clean Architecture & Domain-Driven Design (DDD).
   - **Strategy Pattern** for diverse item ownership models (1P, 3P Merchant, FBB / Fulfillment by Platform).
   - Finite State Machine (FSM) for strict inspection & grading lifecycle.
   - Idempotency & Concurrency control for inventory bin movements.
   - 100% Unit Test coverage on critical domain logic.
3. **Anti-AI-Slop Industrial UI**:
   - Ergonomic, high-contrast, keyboard-first & barcode scanner-friendly interface (designed for warehouse light conditions and fast-paced operators).

---

## 🏢 Business Domain & Inventory Models

| Model Code | Ownership Type | Definisi (Business Meaning) | Return Handling / Disposition Flow |
|---|---|---|---|
| **1P** | First-Party (Milik Gudang Sendiri) | Barang yang dibeli & distok langsung oleh perusahaan. | Grade A: Restock ke bin utama. Grade B: Clearance/Bazaar. Grade C/D: Scrap / Claim ke Principal/Vendor. |
| **3P** | Pure Marketplace (Merchant Dropship) | Barang milik seller/toko luar, dikirim langsung oleh seller. | Retur masuk transit gudang -> Verifikasi resi & isi -> Return to Merchant (RTM) via kurir mitra / Dispute resolution. |
| **FBB** | Fulfillment by Platform (Konsinyasi Gudang) | Barang milik seller, tapi dititipkan dan disimpan di gudang. | Grade A: Restock balik ke dedicated merchant bin. Grade B/C/D: Karantina barang rusak & notifikasi seller untuk retur massal / pemusnahan. |

---

## 📐 Architecture Decision Records (ADR)

### ADR-001: Separation of Concerns with Strategy Pattern for Dispositions
- **Context**: Beda tipe kepemilikan barang (1P, 3P, FBB) membutuhkan aksi lanjutan yang sangat berbeda setelah di-inspeksi (Restock, Return to Merchant, Karantina, Scrap).
- **Decision**: Menerapkan **Strategy Pattern** (`DispositionStrategy` interface) agar kode tidak menggunakan nested `if-else` atau `switch` raksasa yang melanggar *Open-Closed Principle* (OCP).
- **Status**: Accepted.

### ADR-002: State Machine for Return Merchandise Authorization (RMA) Lifecycle
- **Status transitions**:
  `RECEIVED` ➔ `UNBOXED` ➔ `UNDER_INSPECTION` ➔ `GRADED` ➔ `DISPOSITION_PENDING` ➔ `SETTLED` (Restocked / Dispatched / Scrapped).
- **Status**: Proposed.

---

## 🛠️ Tech Stack & Conventions
- **Framework**: Next.js 16 (App Router + Turbopack)
- **Language**: TypeScript (Strict Mode)
- **Database & ORM**: PostgreSQL 16 + Prisma ORM
- **Testing Engine**: Vitest + React Testing Library
- **UI Design System**: Tailwind CSS v4, Clean Enterprise Palette (LinkedIn-inspired): Pure White `#FFFFFF`, Canvas Gray `#F8FAFC`, Corporate Blue `#0A66C2`, Slate Text `#0F172A`/`#334155`, Subtle Borders `#E2E8F0`. Clean, modern, trustworthy, anti-AI-slop.

---

## 📝 Milestone History
- **[2026-11-24 12:46] Milestone 0 - Project Kickoff & Domain Architecture**:
  - Inisialisasi arsitektur dan dokumentasi memori.
  - Pemetaan model bisnis 1P, 3P, dan FBB.
  - Perancangan ADR-001 (Strategy Pattern) & ADR-002 (State Machine).

- **[2026-11-24 13:23] Milestone 1 - Foundation Scaffolding & Core Domain Logic**:
  - Next.js 16.4.6 (App Router + Turbopack), React 19.3, TypeScript 5, Tailwind CSS 4.3.3 initialized.
  - Prisma ORM v6.19.3 dengan PostgreSQL — schema: 7 models, 6 enums, proper indexing & cascading.
  - Clean Architecture folder structure: `services/`, `services/strategies/`, `lib/validators/`, `types/`, `constants/`.
  - **Strategy Pattern** implemented: `FirstPartyDispositionStrategy`, `MerchantDispositionStrategy`, `FbbDispositionStrategy` + factory function.
  - **State Machine** implemented: `RmaStateMachine` with `validateTransition()`, `canTransition()`, `getNextStatuses()`.
  - **Zod Validators**: `loginSchema`, `createReturnOrderSchema`, `createReturnItemSchema` (with business rule: 3P/FBB require merchantName), `createInspectionSchema`.
  - **Vitest** configured with `@vitejs/plugin-react` and jsdom environment.
  - ✅ **74 Unit Tests** — ALL PASSING.

- **[2026-11-24 13:52] Milestone 2 - Database Integration, Auth, & Clean Enterprise UI**:
  - **PostgreSQL 16 Engine**: Database `wrms` dibuat & migrasi `20261124064644_init_wrms_schema` sukses diaplikasikan.
  - **Prisma Seeding (`prisma/seed.ts`)**: 4 akun seeded (Super Admin, Warehouse Lead, QC Specialist, Inbound Operator), 10 Inventory Bins, 4 skenario RMA nyata (1P, 3P, FBB), rekam inspeksi & audit log.
  - **NextAuth v5 Authentication**: JWT strategy, bcryptjs hash password verification, route handler `/api/auth/[...nextauth]`.
  - **Clean Enterprise UI Pivot (LinkedIn-style)**: Pure White `#FFFFFF` + Soft Slate `#F8FAFC` + Corporate Blue `#0A66C2`.
  - **Core Components & Layout**: `Button`, `Input` (dengan `useId` anti-hydration mismatch), `StatusBadge`, `OwnershipBadge` (1P/3P/FBB), `GradeBadge`, `DispositionBadge`, `Sidebar`, `Header`.
  - **Terminal Login (`/login`) & Dashboard (`/dashboard`)**: Terkoneksi live PostgreSQL.
  - ✅ **94 Unit Tests** — ALL PASSING.

- **[2026-11-24 15:45] Milestone 3 - Inbound & Barcode/AWB Scan Module (`/inbound`)**:
  - **`InboundService` with ACID Transaction**:
    - Auto-generated sequential RMA format `RMA-YYYYMMDD-XXXXX`.
    - Pembuatan `ReturnOrder` + `ReturnItem` dalam `prisma.$transaction`.
    - Sinkronisasi kapasitas bin gudang (`currentOccupancy` di-*increment* otomatis).
    - Pencatatan event `INBOUND_REGISTERED` ke `AuditLog`.
  - **Smart AWB Courier Detection (`detectCourierFromAwb`)**:
    - Deteksi otomatis ekspedisi INX (Internal Express), JNE, SiCepat (awalan 00 12 digit), J&T (JT/JP), Anteraja.
  - **API Route Handler (`/api/inbound`)**:
    - `GET`: Pencarian multi-parameter (RMA, AWB, SKU, pengirim) & filter ekspedisi.
    - `POST`: Validasi payload Zod + eksekusi transaksi database.
    - `PATCH`: Transisi status alur (`RECEIVED` ➔ `UNBOXED` ➔ `UNDER_INSPECTION`) dengan validasi `RmaStateMachine`.
  - **Inbound UI (`/inbound`)**:
    - `InboundClientView`: Filter tab status, search bar real-time, tombol aksi *"Bongkar Paket"* dan *"Kirim ke QC"*.
    - `InboundRegistrationModal`: Input resi kurir, pemilih tipe kepemilikan 1P/3P/FBB (dengan validasi nama merchant), pemilihan bin staging, dan 3 tombol quick-scenario demo.
  - **Production Build**: `npm run build` sukses (8 routes).
  - ✅ **106 Unit Tests** — ALL PASSING:
    - `tests/services/inbound-service.test.ts` (12 tests)
    - `tests/services/rma-state-machine.test.ts` (22 tests)
    - `tests/services/disposition-strategy.test.ts` (22 tests)
    - `tests/validators/schemas.test.ts` (24 tests)
    - `tests/services/rma-constants.test.ts` (6 tests)
    - `tests/components/badge.test.tsx` (14 tests)
    - `tests/components/ui.test.tsx` (6 tests)

- **[2026-11-24 16:40] Milestone 4 - Real Warehouse Inbound: Handover Manifest & Trade Types (TD/TC/CC)**:
  - **Prisma Schema Refactor**:
    - Model `HandoverManifest` (`manifestNumber`, `logisticsPartner`, `driverName`, `vehiclePlate`, `totalKoli`, `totalPackages`).
    - Enum `TradeType`: **TD** (*Trade Discount* — 1P Beli Putus), **TC** (*Trade Consignment* — FBB Konsinyasi), **CC** (*Commission* — 3P Marketplace).
    - `ReturnOrder` field `koliCount`, `isHandoverComplete`, `handoverAt`, `handoverManifestId`.
    - Database migration `20261124093517_add_handover_manifest_and_tradetype` applied.
  - **Realistic Seed Data (`prisma/seed.ts`)**:
    - Pre-registered master RMA records waiting for courier drop-off (`RMA100103`, `RMA100104`, `RMA100105`).
  - **Handover Service (`src/services/handover-service.ts`)**:
    - `lookupCode`: Pencarian instan data master retur saat barcode AWB atau RMA di-scan.
    - `createManifest`: Penyelesaian sesi serah terima kurir dalam `prisma.$transaction` tanpa mengubah status alur gudang sembarangan.
  - **New Inbound UI (`src/app/(dashboard)/inbound`)**:
    - Tab 1: **"Sesi Serah Terima Kurir (Tembak Barcode)"** dengan cell input AWB, RMA, jumlah koli fisik, live match preview, dan total koli counter.
    - Tab 2: **"Master Data Retur"** dengan **Kode RMA sebagai Primary Key**, filter TD/TC/CC, dan status serah terima kurir.
    - **Modal Bukti Serah Terima Resmi (`HandoverManifestModal`)**: Format surat tanda terima WRMS lengkap dengan kolom tanda tangan driver ekspedisi & admin inbound + print support.
    - **Ergonomics & Scanner Loop**: Input row sejajar 100% (label height `min-h-[22px]`, zero vertical skew). Alur keyboard otomatis: Scan AWB [Enter] ➔ Scan RMA [Enter] ➔ Isi Koli [Enter] ➔ Data masuk antrean & pointer cursor otomatis kembali ke input AWB!
  - **Production Build**: `npm run build` sukses (10 routes).
  - ✅ **117 Unit Tests** — ALL PASSING:
    - `tests/services/handover-service.test.ts` (8 tests)
    - `tests/services/inbound-service.test.ts` (12 tests)
    - `tests/services/rma-state-machine.test.ts` (22 tests)
    - `tests/services/disposition-strategy.test.ts` (22 tests)
    - `tests/validators/schemas.test.ts` (24 tests)
    - `tests/services/rma-constants.test.ts` (6 tests)
    - `tests/components/badge.test.tsx` (17 tests)
    - `tests/components/ui.test.tsx` (6 tests)

- **[2026-11-25 00:15] Milestone 5 - QC Inspection & Grading Workbench Module (`/inspection`)**:
  - **`InspectionService` (`src/services/inspection-service.ts`)**:
    - `recordInspection`: ACID transaction execution via `prisma.$transaction`.
    - Integrasi **ADR-002 (State Machine)**: Transisi aman status RMA (`RECEIVED` ➔ `UNBOXED` ➔ `UNDER_INSPECTION` ➔ `GRADED`) dengan validasi anti-loncat status.
    - Integrasi **ADR-001 (Strategy Pattern)**: Auto-calculation rekomendasi disposisi instan berdasarkan tipe kepemilikan barang (**TD** / **TC** / **CC**) dan Grade (**Grade A/B/C/D**).
    - Penyimpanan riwayat inspeksi ke `InspectionRecord`, update grade item, dan audit log `QC_INSPECTION_COMPLETED`.
    - `getInspectionQueue` & `getRmaDetail`: Pencarian cepat dan query antrean meja QC.
  - **API Route Handler (`/api/inspection`)**:
    - `GET`: Pencarian antrean meja QC & detail RMA spesifik.
    - `POST`: Validasi payload inspeksi dengan `createInspectionSchema` dan eksekusi grading.
  - **QC Workbench UI (`src/app/(dashboard)/inspection`)**:
    - **Header KPI**: Counter antrean menunggu inspeksi & paket sudah di-grade.
    - **Scanner Barcode Meja QC**: Fast scan input RMA/Resi [Enter] dengan tombol tembak contoh instan.
    - **Active Workbench View**:
      - Kolom kiri: Info paket, Kode RMA, Nomor Resi, Kurir, Tipe Bisnis (TD/TC/CC), detail SKU/produk, serta keluhan retur customer.
      - Kolom kanan: Checkbox pemeriksaan segel pabrik (Seal Intact) & kesesuaian deskripsi, 4 Interactive Grade Cards (Grade A, B, C, D), input kondisi fisik dengan template cepat, catatan QC, serta **Dynamic Auto-Disposition Recommendation Card** (Strategy Pattern) yang otomatis menampilkan alokasi bin dan status notifikasi seller.
    - **Tabel Antrean Meja QC**: Filter tab (Semua, Belum di-QC, Sudah di-Grade), filter Trade Type, search bar, dan tombol langsung *"Periksa QC"*.
  - **Production Build**: `npm run build` sukses (12 routes).
  - ✅ **136 Unit Tests** — ALL PASSING (9 test files).

- **[2026-11-25 08:11] Milestone 6 - Disposition Engine (`/disposition`), Inventory Bins (`/inventory`), & Audit Trail Logs (`/reports`)**:
  - **`DispositionExecutionService` (`src/services/disposition-execution-service.ts`)**:
    - `executeDisposition`: ACID transaction via `prisma.$transaction` untuk eksekusi keputusan akhir (`RESTOCK`, `CLEARANCE_SALE`, `RETURN_TO_MERCHANT`, `QUARANTINE`, `SCRAP`).
    - Integrasi **ADR-002 (State Machine)**: Transisi aman `GRADED` ➔ `DISPOSITION_PENDING` ➔ `SETTLED` (menolak item yang belum di-QC).
    - **Bin Capacity & Occupancy Sync**: Validasi kapasitas bin tujuan, decrement bin asal, increment bin tujuan, dan pencatatan `DispositionAction` + nomor resi pengembalian ke seller (`merchantDispatchTrackingNumber`).
    - Pencatatan event `DISPOSITION_EXECUTED` ke `AuditLog`.
  - **API Route Handler (`/api/disposition`)**: `GET` antrean barang yang sudah di-grade & `POST` eksekusi routing bin.
  - **Disposition Engine UI (`src/app/(dashboard)/disposition`)**:
    - Fast Barcode Scanner RMA + pill contoh cepat, rekomendasi otomatis dari Strategy Pattern, pemilih bin dengan indikator kapasitas, input resi balik seller untuk `RETURN_TO_MERCHANT`, serta tabel status (`Menunggu Disposisi` / `Settled`).
  - **Inventory Bins UI (`src/app/(dashboard)/inventory`)**:
    - Monitoring 10 zona bin gudang dengan progress bar okupansi, filter zona (`INBOUND_STAGING`, `QC_AREA`, `RESTOCK`, `CLEARANCE`, `MERCHANT_RETURN`, `QUARANTINE`, `SCRAP`), dan panel detail daftar barang di dalam bin terpilih.
  - **Audit Trail Logs UI (`src/app/(dashboard)/reports`)**:
    - Immutable ledger viewer menampilkan seluruh aktivitas gudang dengan filter aksi, pencarian, dan expandable diff `previousState` ➔ `newState`.
  - **Production Build**: `npm run build` sukses (16 routes / 15 app routes + `/_not-found`).
  - ✅ **144 Unit Tests** — ALL PASSING (10 test files, termasuk `tests/services/disposition-execution.test.ts`).
- **[2026-12-07 09:00] Milestone 7 - Modul Packer: Disposisi Ship-Out ➔ Packer ➔ Outbound**:
  - **Masalah yang diperbaiki**: `DispositionExecutionService` memperlakukan `RETURN_TO_MERCHANT` sama seperti disposisi storage (langsung `SETTLED`), padahal barang belum dikemas/diserahkan secara fisik.
  - **Schema**: Enum baru `PackingStatus` (`NOT_APPLICABLE` ➔ `PENDING_PACKING` ➔ `READY_TO_PACK` ➔ `PACKED` ➔ `HANDED_TO_OUTBOUND`), `RETURN_TO_CUSTOMER` (baru di `DispositionType`), `OUTBOUND_STAGING` (baru di `BinType`). Model baru `PackerHandoverManifest` & `OutboundHandoverManifest`.
  - **`PackerService` & `OutboundHandoverService`** (baru): queue management, handover manifest, konfirmasi terima, packing (dengan `packageCode` shared per box), serah terima ke Outbound.
  - **Integrasi ke `DispositionExecutionService`**: validasi bin wajib `OUTBOUND_STAGING` untuk disposisi ship-out, auto-set `packingStatus`.
  - **UI `/packer`**: 3 tab (Menunggu Serah Terima, Meja Kerja Packing, Siap ke Outbound). API baru: `/api/packer`, `/api/packer/handover`, `/api/outbound-handover`.
  - ✅ **171 Unit Tests** — ALL PASSING.
- **[2026-12-08 10:00] Milestone 8 - Fix Alur Stock Control: Validasi Fisik QC➔SC Terintegrasi dengan Putaway**:
  - **Masalah yang diperbaiki**: `confirmScReceipt` hanya stamp timestamp tanpa validasi qty/berat aktual, dan putaway berjalan sendiri di halaman terpisah (`/disposition`) tanpa terhubung ke proses serah terima.
  - **Refactor penting**: logic inti `executeDisposition` diekstrak jadi `executeDispositionWithinTx` (function standalone, menerima `tx` dari transaksi caller) — memungkinkan dipanggil dari dalam transaksi SC tanpa nested `$transaction`.
  - **Schema**: Enum baru `ScValidationStatus` (`PENDING`/`MATCHED`/`DISCREPANCY`/`RESOLVED`), field validasi di `ReturnOrder` & `ReturnShipment`.
  - **`WarehouseHandoverService`**: `confirmScReceipt` lama dihapus total, diganti `recordScValidationAndPutaway` (validasi qty + berat dengan toleransi `WEIGHT_DISCREPANCY_ABSOLUTE_KG`/`PERCENT`, match ➔ langsung putaway dalam transaksi yang sama; mismatch ➔ `DISCREPANCY`, ditahan) dan `resolveScDiscrepancy`.
  - **UI**: 2 tab baru di `/qc-handover` — "Validasi & Putaway" dan "Discrepancy" (`sc-validation-tab.tsx`).
  - ✅ **182 Unit Tests** — ALL PASSING.
- **[2026-12-09 11:00] Milestone 9 - Modul RL (Penjadwalan Outbound) & Reconciliation + HOLD di Tim Outbound**:
  - **Schema**: Enum baru `OutboundDestinationType`, `OutboundReconciliationStatus`. Model baru `OutboundSchedule` (1 jadwal aktif per `ReturnItem`, upsert-based untuk re-schedule). Field reconciliation baru di `ReturnItem`.
  - **`RlScheduleService`** (baru): `createOrUpdateSchedule`, `getScheduleBoard`, `deleteSchedule`, `searchShipOutItems`.
  - **`OutboundHandoverService.confirmOutboundReceipt`**: diperluas jadi reconciliation penuh terhadap jadwal RL via helper `checkReconciliation` (shared dengan `resolveOutboundHold`) — item tanpa jadwal ➔ `HOLD_UNSCHEDULED`, tujuan tidak cocok ➔ `HOLD_MISMATCH`, cocok ➔ `MATCHED`/`RELEASED`.
  - **UI**: Halaman baru `/rl-schedule` (Input Jadwal Harian, Menunggu Kedatangan Fisik) dan `/outbound-holds` (monitoring HOLD + aging + retry). Badge merah dinamis di sidebar untuk jumlah HOLD aktif.
  - **Catatan scope**: reconciliation hanya untuk destinasi `MERCHANT`/`CUSTOMER`; `SUPPLIER`/`SERVICE_CENTER` dicatat untuk visibilitas RL saja.
  - ✅ **~193 Unit Tests** — ALL PASSING.
- **[2026-12-11 09:00] Milestone 10 - Auto-Branch Handover Ship-Out Tepat Saat QC Selesai**:
  - **Masalah yang diperbaiki**: percabangan ship-out vs storage baru terjadi setelah seseorang manual membuka Disposition Engine, padahal di real workflow percabangan terjadi persis saat QC menentukan actionType.
  - **`InspectionService.recordInspection`**: setelah rekomendasi Strategy Pattern dihitung, disposisi ship-out (`isShipOutDisposition`) langsung di-auto-execute dalam transaksi yang sama (reuse `executeDispositionWithinTx`), dengan bin `OUTBOUND_STAGING` dipilih otomatis via `findAvailableBinByType` (fetch-then-filter, karena Prisma tidak bisa compare 2 kolom di `where`). Guard: hanya jalan kalau `packingStatus` masih `NOT_APPLICABLE` (cegah double-execute saat Re-QC).
  - **`WarehouseHandoverService.getReadyForScHandover`**: exclude order yang semua item-nya sudah ship-out (known limitation: order campuran tetap muncul, granularity handover masih per-order).
  - ✅ **207 Unit Tests** — ALL PASSING.
- **[2026-12-14 14:00] Milestone 11 - Bug Fix Pasca Integrasi (M7-M10) & Restrukturisasi Alur Handover**:
  - **Bug fix**: `findAvailableBinByType` dipertegas tipenya jadi `BinType` (bukan `string`, cegah `TS2322`); `DispositionAction.orderBy` salah nama field (`performedAt` ➔ `executedAt`, field yang benar-benar ada cuma `performedById`); dead code tombol "Confirm Receipt" lama di `/disposition` yang masih manggil API shape lama (pre-Milestone 8) dihapus, diganti banner pengarah ke `/qc-handover`.
  - **Restrukturisasi alur handover (QC ➔ SC vs QC ➔ Packer jadi 2 jalur eksplisit)**: `/qc-handover` dipecah jadi 2 lane terpisah (`qc-handover-lanes.tsx`) — serah terima ke SC dan serah terima ke Packer (`qc-packer-handover-view.tsx`) — sehingga aksi "pilih petugas Packer & serahkan" pindah dari `/packer` ke `/qc-handover`; `/packer` murni jadi meja kerja Packer (konfirmasi terima ➔ packing ➔ serah ke Outbound). Logic manifest diekstrak ke `src/lib/packer-manifest.ts` (pure function, dengan unit test sendiri).
  - **Tambahan**: `prisma/seed-bins.ts` — seed bin idempotent (skip kalau sudah ada, tidak pernah delete), alternatif dari `seed.ts` yang destruktif.
  - ✅ **Seluruh test suite tetap hijau pasca restrukturisasi.**
- **[2026-12-16 10:00] Milestone 12 - Storage Bin Management: Halaman Create Storage Khusus Super Admin**:
  - **Masalah yang diperbaiki**: kategori storage real di lapangan (Notmatch, Keep Log, Keep WH, Keep PO — sudah ada sebagai `QcConfigOption.CATEGORY`) collapse ke `BinType` generik (`QUARANTINE`/`RESTOCK`), menyebabkan Notmatch & Keep Log ketumpuk di bin yang sama secara sistem. Bin baru juga cuma bisa ditambah lewat seed script, tidak ada UI untuk operasional.
  - **Schema**: 4 `BinType` baru (`NOT_MATCH`, `KEEP_LOG`, `KEEP_WH`, `KEEP_PO`), field struktural `zone`/`rack`/`level` di `InventoryBin` + unique constraint kombinasi kategori+koordinat.
  - **Koreksi data**: `defaultBinType` tiap kategori di `seed-qc-options.ts` diarahkan ke BinType masing-masing (termasuk pembatalan keputusan `KEEP_PO ➔ OUTBOUND_STAGING` dari Milestone 7 — berdasarkan klarifikasi alur bisnis, Keep PO disimpan dulu di storage, bukan ship-out langsung, sampai ada request penurunan dari tim RL).
  - **`StorageBinService`** (baru): `createStorageBin` (generate kode otomatis dari koordinat Zona-Rak-Level via `generateStorageBinCode`, format `{PREFIX}-{Zona}-{Rak}-{Level}`), `updateBinCapacity`, `deleteBin` (ditolak kalau bin masih berisi).
  - **UI `/storage-config`** (Super Admin only, pola auth-guard sama seperti `/qc-settings`): tabel bin dengan filter kategori, live preview kode sebelum submit, progress bar occupancy.
  - ✅ Unit test baru untuk `StorageBinService` & `generateStorageBinCode`.
- **[2026-12-24] Milestone: Page Reverse Logistic & Tiket Instruksi (Issue #43)**:
  - **Keputusan**: instruksi RL adalah satu-satunya acuan pergerakan barang. `OutboundSchedule` dilebur ke `RlInstruction` (data lama disalin lewat migrasi). Outbound tidak lagi membandingkan tujuan dengan keputusan QC; HOLD hanya bila tidak ada instruksi pengiriman aktif.
  - **Satu tiket aktif per barang** dijamin kolom unik `activeKey` (diisi selama OPEN/IN_PROGRESS, NULL setelah ditutup).
  - **UI**: `/reverse-logistic` (belum ada instruksi, cari & pilih, upload Excel, daftar tiket) dan `/sc-tickets` (terima/tolak). Role baru `REVERSE_LOGISTIC`.
  - **Belum**: eksekusi fisik tiket (SC → QC, SC → Packer, pindah bin), dan penanganan barang yang datang lagi setelah pernah keluar.
- **[2026-12-24] Milestone: Eksekusi Tiket RL & Barang Datang Lagi (Issue #45)**:
  - **Eksekusi oleh SC** (`RlExecutionService`): relokasi dengan konfirmasi kode bin, serah terima storage → Packer lewat manifest yang sama dengan jalur QC, dan siklus QC ulang (serahkan → hasil QC → terima kembali).
  - **Barang datang lagi**: untuk balikan SC, gagal kirim MP, dan pengganti tukar guling dibuat baris `ReturnItem` baru (`previousItemId` unik); baris lama tetap sebagai riwayat manifest outbound.
  - **Stok**: barang yang dilepas outbound dikeluarkan dari bin.
- **[2026-12-24] Milestone: Koli, Serah Terima Outbound → Kurir, Register Outbound (Issue #47)**:
  - **Keputusan**: barang baru dianggap keluar saat diserahkan ke kurir, bukan saat Outbound menerima dari Packer. Konfirmasi terima hanya mengecek instruksi RL (`MATCHED`/`RELEASED` dengan `outboundReleasedAt` kosong = siap kirim). Bin, tiket, dan status RMA berubah di `CourierHandoverService`.
  - **Koli** (`Koli`, relasi lewat `packageCode`): wajib ditimbang, diserahkan utuh, dan boleh berisi beberapa RMA hanya bila jenis, tujuan, dan logistik instruksinya sama (`src/lib/koli.ts`).
  - **AWB** wajib per RMA kecuali Tukar Guling dan IR; RL bisa melengkapinya di tiket aktif, atau Outbound mengisinya saat serah terima.
  - **UI**: `/outbound` (konfirmasi terima, serah ke kurir) dan `/outbound-register` (tabel + export xlsx).
- **[2026-12-24] Milestone: Surat Jalan Seragam & Arsip Lengkap (Issue #49)**:
  - **Satu format** untuk semua serah terima di `/surat-jalan/[type]/[id]` (di luar layout dashboard). `SuratJalanService` menyusun isinya; dua modal cetak lama dihapus.
  - **Cetak ulang = isi saat diserahkan**: manifest Packer dibaca dari audit log; manifest QC→SC disaring dengan `wasOnScRoute`.
  - **QC ulang** punya manifest dua arah (`ReQcManifest`), bisa banyak tiket. QC → SC adalah langkah baru di `/qc-handover`; SC baru bisa menerima kembali setelahnya.
  - **Manifest History** menampilkan semua jenis (300 terbaru per jenis).
- **[2026-12-24] Milestone: Halaman Storage & Rombak Inventory (Issue #51)**:
  - **Pembagian**: `/storage` dari sisi tempat (tipe bin → bin → isi), `/inventory` dari sisi barang (semua barang di gudang, termasuk yang belum masuk rak).
  - **Keputusan**: posisi barang diturunkan dari tahap proses (`src/lib/item-position.ts`), bukan hanya dari `currentBinId`. Halaman RL memakai fungsi yang sama.
  - **Bin staging inbound** dilepas saat barang diserahkan ke QC (audit `BIN_RELEASED`). Data lama dirapikan dengan `prisma/release-inbound-staging.ts` (dry-run tanpa `--apply`).
  - **Batasan**: posisi dihitung di aplikasi, jadi `/inventory` memuat semua barang di gudang sebelum dipaginasi.
- **[2026-12-24] Milestone: Import Data Retur ke Master Data (Issue #53)**:
  - **Jalur sementara** sampai ada API sistem return management: upload `.csv`/`.xlsx` di `/master-data` (Super Admin), preview lalu import.
  - **Keputusan**: RMA yang sudah ada diganti isinya (import idempoten); satu baris salah menolak seluruh RMA; AWB milik RMA lain ditolak; No RMA dan AWB disimpan huruf besar. Data operasional gudang tidak disentuh.
  - **Belum**: melengkapi barang pada RMA yang sudah diterima gudang sebelum datanya diimport.

- **[2026-12-24] Perbaikan: Status `SETTLED` & Nomor Manifest (Issue #55)**:
  - **ADR:** RMA `SETTLED` ditentukan di satu tempat (`src/lib/order-settlement.ts`): semua barang keluar gudang, tersimpan lewat Stock Control, atau hilang (BAC), tanpa QC ulang berjalan. Jalur SC, kurir, dan tiket RL memakai aturan yang sama.
  - **ADR:** Penomoran `count() + 1` dikunci per prefix dengan `pg_advisory_xact_lock` (`src/lib/sequence-lock.ts`), tanpa migrasi.

- **[2026-12-24] Milestone: Checklist SC & Putaway Terpisah (Issue #67)**:
  - **ADR:** validasi dan putaway dipisah, menggantikan putaway satu aksi dari Issue #21 (ADR-006/007). Checklist dikerjakan di area QC, sekali submit per manifest; barang baru tercatat di bin setelah putaway dikonfirmasi di `/disposition`. Di antaranya posisi barang "Menunggu Putaway".
  - **ADR:** berat cukup ditimbang sekali saat serah terima, jadi toleransi berat (ADR-008) dihapus. SC menimbang ulang hanya untuk selisih berat; hasilnya disimpan di `scActualWeightKg` dan menjadi berat yang berlaku (`effectiveWeightKg`). Berat asli tidak ditimpa supaya cetak ulang surat jalan tetap sama.
  - **Otomatis dari QC:** disposisi dari action QC, saran bin dari `defaultBinType` kategori QC (`src/lib/putaway.ts`).
  - **Selisih tidak menahan RMA lain.** RMA yang tidak dicentang masuk Discrepancy.
  - **Belum:** penutupan barang yang tidak pernah ditemukan di serah terima QC → SC.

- **[2026-12-24] Milestone: QC Result sebagai Arsip Tunggal & Kunci Edit (Issue #69)**:
  - Tab QC Completed dan All di `/inspection` dihapus. `/qc-results` menampilkan hasil terbaru per barang per kedatangan beserta riwayatnya, dengan filter dan paginasi di server (`QcResultService`).
  - **ADR:** aturan kunci edit ada di satu tempat (`qcEditLock` di `src/lib/qc-result.ts`) dan diperiksa di `InspectionService.recordInspection`. Hasil QC terkunci sejak diserahkan ke SC, terbuka saat RMA selisih; barang yang sudah diterima SC lewat tiket QC ulang.
  - Edit yang mengubah jalur barang ikut menyesuaikan status selisih (`syncDiscrepancyAfterQcEdit`).
  - Form QC membuka barang yang masih ada di gudang, bukan baris lama yang sudah digantikan kedatangan baru.

- **[2026-12-24] Milestone: Status Posisi Paket di Register Inbound (Issue #71)**:
  - Tiga status per kedatangan (At Inbound, Handed Over to QC, Received by QC) dengan filter, jumlah per status, dan kolom waktu di halaman serta export Excel.
  - **ADR:** status dihitung dari `qcHandoverAt`/`qcReceivedAt` (`src/lib/inbound-status.ts`), tidak disimpan di kolom baru. Status berhenti di Received by QC karena tanggung jawab inbound selesai di sana.
  - Paket Pending adalah paket At Inbound yang diterima sebelum hari ini (WIB); peringatannya tidak bergantung pada filter.

- **[2026-12-24] Milestone: Penyederhanaan Halaman Inbound (Issue #73)**:
  - Data dummy, tombol contoh, dan teks bantuan dihapus; data kurir dan scan digabung dalam satu kartu.
  - Logistik mengikuti pilihan petugas dan tidak lagi diganti oleh hasil scan. Perbedaan dengan data master hanya diperingatkan (`src/lib/courier-match.ts`).

- **[2026-12-24] Perbaikan: Scan Masuk ke Kolom Koli (Issue #75)**:
  - Pop-up kedatangan ulang memakai `<dialog>` modal, jadi form di belakangnya tidak menerima ketikan scanner. Jenis kedatangan wajib dipilih petugas, dan scan saat pop-up terbuka ditolak (`src/lib/scan-detector.ts`).
  - Koli dibatasi 1–99 di halaman dan server (`src/constants/koli.ts`).

- **[2026-12-25] Milestone: Dashboard Harian & Peringatan Scan Ganda (Issue #77)**:
  - Dashboard hanya memuat kebutuhan harian: barang datang, di QC, akan masuk gudang, akan keluar, progress per petugas QC, dan kapasitas per kategori (`DashboardService`). Tabel tiket terbaru dan tombol pintas dihapus.
  - **ADR:** angka dashboard diturunkan dari aturan yang sudah ada (posisi `/inventory`, hasil terbaru `/qc-results`, `/inbound-register`), bukan dari status RMA, supaya sama dengan halaman rinciannya.
  - Serah terima kurir memperingatkan paket yang sudah ada di daftar saat RMA-nya di-scan, sebelum Koli diisi (`src/lib/inbound-session.ts`).
  - **ADR:** satu AWB bisa membawa beberapa RMA, jadi paket dicocokkan lewat nomor RMA saja dan AWB di Master Data tidak lagi unik. Scan AWB yang berisi beberapa RMA wajib dilanjutkan scan per RMA (`src/lib/shared-awb.ts`).
  - **ADR:** koli adalah jumlah box fisik. RMA yang ikut box RMA lain di AWB yang sama dicatat 0 koli supaya totalnya sama dengan box yang diterima. Urutannya (1/2, 2/2) disimpan di `ReturnShipment.boxId/boxIndex/boxRmaCount` saat manifest terbit, dan di surat jalan sel AWB dan koli satu box digabung.

- **[2026-12-25] Milestone: Tampilan Baru Dashboard (Issue #79)**:
  - Kartu ringkasan berikon, progress QC per petugas dalam satu baris, dan kapasitas per kategori dengan filter Semua/Terisi/Kosong. Sumber angkanya tetap `DashboardService`.
  - Font khusus dashboard dimuat lewat `next/font/google`, jadi disajikan dari server sendiri; build pertama butuh akses internet.
  - **ADR:** status online dihitung dari `User.lastSeenAt` yang diisi ping setiap menit selama aplikasi terbuka (`/api/presence`), karena sesi login memakai JWT dan tidak tercatat di server.

- **[2026-12-25] Milestone: RMA di Luar Master Data (Issue #81)**:
  - RMA yang tidak ada di Master Data tetap diterima dan dihitung sebagai 1 barang di dashboard dan `/inventory`. QC melengkapi SKU, nama produk, quantity, dan tipe trade di `/inspection/[rmaNumber]` sebelum form pemeriksaan terbuka.
  - **ADR:** baris `ReturnItem` baru dibuat saat QC melengkapi data, bukan baris sementara di Inbound, supaya tidak ada SKU palsu di data operasional. Kepemilikan diturunkan dari tipe trade, sama seperti import Master Data.
  - **Belum:** integrasi API sistem return management, yang akan membuat pengisian ini hanya jadi cadangan.

- **[2026-12-25] Milestone: Penerima QC & Ditolak QC (Issue #83)**:
  - Inbound wajib memilih petugas QC penerima. Semua petugas QC boleh scan, tetapi Selesai Terima hanya oleh penerima itu atau Warehouse Lead. Surat jalan Inbound → QC dicetak setelahnya dan hanya berisi paket yang diterima.
  - **ADR:** tanggung jawab pindah saat Selesai Terima, bukan saat manifest dibuat. Paket yang belum di-scan dilepas dari manifest dan kembali "belum diserahkan", jadi penyerahan ulangnya memakai alur yang sama. Status RMA mundur lewat `RmaStateMachine.statusAfterQcRejection`, hanya bila belum dinilai.
  - **ADR:** kasus disimpan di `QcRejection` beserta salinan kedatangannya. Saat diputuskan salah input, belum sampai, atau hilang, baris `ReturnShipment` dihapus supaya semua hitungan benar tanpa filter tambahan dan kedatangan aslinya menjadi kedatangan pertama. Register Inbound dan surat jalan kurir membaca salinannya.
  - **Belum:** barang yang hilang setelah diterima QC.

- **[2026-12-25] Milestone: Barang Hilang setelah Diterima QC (Issue #85)**:
  - QC melaporkan paket yang tidak ditemukan dari Pending QC Queue atau form pemeriksaan. Kasusnya masuk tab Investigasi di `/qc-handover` bersama tolakan Packer. Scan paketnya di `/inspection` menutup kasus sebagai ketemu; kalau hilang, Warehouse Lead mencatat nomor BAC.
  - **ADR:** kasus dari QC menunjuk ke kedatangan paket (`ItemInvestigation.returnShipmentId`), bukan ke barang. RMA di luar Master Data jadi bisa dilaporkan sebelum datanya lengkap, dan paket susulan yang hilang tidak menahan barang utamanya. Status barangnya diturunkan di satu tempat (`packageCaseStatus` di `src/lib/investigation.ts`).
  - **ADR:** penanggung jawab penerimaan QC adalah petugas yang menekan Selesai Terima, bukan yang men-scan. Berlaku juga untuk tolakan Packer. Manifest lama tanpa catatan penutup tetap memakai petugas yang men-scan.
  - RMA menjadi `SETTLED` setelah BAC dicatat bila tidak ada barang lain yang diproses, termasuk dari `UNDER_INSPECTION` bila semua barangnya hilang (`RmaStateMachine.canSettle`). RMA lama yang BAC-nya sudah tercatat tidak ikut diubah.
  - **Belum:** barang yang hilang setelah dinilai QC di jalur Stock Control (tertahan di Discrepancy), dan barang yang ketemu setelah BAC.

- **[2026-12-26] Milestone: Antrean QC Ringkas & Tab di URL (Issue #87)**:
  - Pending QC Queue memakai satu tombol Action per baris. Kolom Handed Over By dan Quick Pick dihapus.
  - **ADR:** tab halaman disimpan di URL lewat `useUrlTab` (`src/lib/use-url-tab.ts`), jadi back, reload, dan link langsung membuka tab yang sama. Pencarian dan dropdown filter tidak ikut.
  - **ADR:** hook menulis URL dengan meneruskan `window.history.state`, bukan `null` seperti contoh di dokumentasi Next.js. Dengan `null`, router membatalkan `router.refresh()` yang sedang berjalan, sehingga pindah tab tepat setelah menyimpan menampilkan data lama.

- **[2026-12-26] Milestone: Form QC Mengikuti Cara Kerja QC (Issue #89)**:
  - Form QC terbuka kosong dan mencatat hasil cek: kesesuaian dengan sistem, qty fisik, CG/NCG, kemasan, kondisi, fungsi, kelengkapan, dan alasan customer. Aturannya ada di `src/lib/qc-form.ts` dan dipakai form serta server.
  - **ADR:** QC memilih satu tujuan: disimpan di storage, atau langsung ke Packer (Send MP / Send Cust). Tindak lanjut barang yang disimpan ditentukan tiket RL, jadi putaway mencatat disposisi `STORED`. Action lama dinonaktifkan, bukan dihapus, supaya hasil lama tetap terbaca.
  - **ADR:** grade dihitung server dari hasil cek dan tidak dipengaruhi storage, karena storage bebas dipilih QC.
  - **ADR:** `ReturnItem.quantity` berisi qty fisik setelah QC, supaya SC, bin, dan Packer memakai satu angka. Qty sistem disimpan di `InspectionRecord.systemQuantity`. Surat jalan QC → SC memakai qty saat diserahkan, jadi cetak ulangnya tidak berubah.
  - **ADR:** satu RMA hanya berisi satu SKU. Import Master Data dan form Lengkapi Data menolak lebih dari satu.
  - Storage baru: BKP dan MP International.
  - **Belum:** tiket RL untuk destroy dan klaim, form ringkas BKP, dan paket kosong.

- **[2026-12-26] Milestone: Foto QC Tampil di Mode Production (Issue #91)**:
  - Foto yang baru diunggah tampil tanpa restart server dan hanya bisa dibuka user yang login.
  - **ADR:** foto disimpan di `uploads/qc/`, bukan `public/`, dan disajikan lewat `src/app/uploads/qc/[filename]/route.ts`. Di mode production, Next.js membaca daftar isi `public/` satu kali saat server start. Alamat fotonya tetap `/uploads/qc/...`, jadi hasil QC lama tidak diubah.
  - **ADR:** ekstensi file ditentukan dari jenis filenya, bukan dari nama yang dikirim browser (`src/lib/qc-photo.ts`).
  - Foto lama harus dipindahkan dari `public/uploads/qc/`, karena file di `public/` dicocokkan sebelum route handler dan bisa dibuka tanpa login.

- **[2026-12-26] Milestone: Menu Titik Tiga di QC Result (Issue #93)**:
  - View, Edit, dan Print digabung ke satu tombol titik tiga per baris. Alasan Edit terkunci tertulis di menu, dan klik baris membuka View.
  - Menu aksi per baris dipindah ke `src/components/ui/action-menu.tsx` dan dipakai juga oleh Pending QC Queue. Tabel lain yang butuh menu serupa memakai komponen ini.

- **[2026-12-26] Milestone: Serah Terima QC → SC dalam Satu Tab (Issue #94)**:
  - Memilih barang, mengisi berat, dan menyerahkan ada di satu tab. Scan beruntun mencentang RMA, dan kode yang masuk ke kolom berat diproses sebagai scan (`src/lib/sc-handover.ts`). Tabnya menjadi Serahkan ke SC, Checklist SC, Selisih, dan Riwayat.
  - **ADR:** berat QC → SC opsional, maksimal 1000 kg. Berat tidak menentukan proses apa pun karena Packer menimbang per koli, tetapi tetap dicatat untuk investigasi barang hilang.
  - **ADR:** checklist dan selisih tidak boleh diselesaikan petugas yang menyerahkan manifestnya. Penerima hanya Operator atau Warehouse Lead, karena belum ada peran khusus Stock Control.
  - **ADR:** surat jalan QC → SC baru bisa dicetak setelah checklist selesai, sama seperti Inbound → QC. Penerimanya petugas yang menyelesaikan checklist, dan RMA yang pernah selisih selalu bertanda ditahan supaya cetak ulangnya sama.
  - Riwayat dan surat jalan memakai isi manifest yang sama (`scManifestRows`), yaitu barang dan hasil QC pada saat diserahkan.
  - **Belum:** peran khusus Stock Control.

- **[2026-12-27] Milestone: Form QC Baru, Draft Isian, Tanggal Expired & SN / IMEI (Issue #97)**:
  - Isian form QC dan Lengkapi Data Barang tidak hilang saat halaman di-refresh. Barang CG bisa dicatat tanggal expired-nya, barang NCG bisa dicatat SN / IMEI-nya (boleh lebih dari satu), dan pilihan tujuan di form QC tampil tanpa keterangan.
  - **ADR:** draft disimpan di `localStorage` lewat `useFormDraft` (`src/lib/use-form-draft.ts`), dengan kunci per petugas, barang, dan kedatangan karena komputernya dipakai bergantian. Draft mencatat hasil QC yang menjadi dasarnya, dan dibuang kalau sudah ada hasil yang lebih baru. Form baru yang butuh draft memakai hook ini.
  - **ADR:** tanggal expired hanya disimpan untuk CG dan SN / IMEI hanya untuk NCG. Server membuang yang tidak sesuai jenis barangnya. Keduanya opsional dan tidak mempengaruhi grade.
  - **ADR:** SN dan IMEI dicatat dalam satu daftar (`InspectionRecord.serialNumbers`) tanpa pemeriksaan format, dan jumlahnya tidak dicocokkan dengan qty karena satu barang bisa punya dua IMEI dan satu SN.
  - Form QC memakai dua kolom: pertanyaan di kiri, Ringkasan Paket (info produk, alasan retur, resi), kemajuan 11 isian wajib, dan tombol Simpan di kanan. Panelnya sticky; `<main>` di layout dashboard melepas `overflow` untuk halaman yang punya `data-sticky-panel`.
  - **ADR:** "Isi semua normal" hanya mengisi yang masih kosong, dan tidak mengisi Jenis barang serta Sesuai alasan customer. Barang yang diklaim mati tetapi ternyata normal berarti tidak sesuai alasan customer, jadi jawabannya tidak bisa ditebak sistem.
  - **Belum:** draft untuk scan Handover QC di Inbound, Serah ke Kurir di Outbound, dan tiket RL. Peringatan barang hampir expired dan pencarian lewat SN / IMEI juga belum ada.

- **[2026-12-27] Milestone: Berat Tidak Hilang & Catatan SC (Issue #99)**:
  - Tab Serahkan ke SC menampilkan jumlah yang dicentang dan ditimbang, dengan filter Belum dicentang dan Belum ditimbang. Melepas centang tidak lagi menghapus berat.
  - **ADR:** centang dan berat disimpan sebagai dua data terpisah di draft (`parseHandoverDraft` di `src/lib/sc-handover.ts`). Draft format lama tetap terbaca.
  - **ADR:** catatan SC disimpan di kolom `scNotes`, terpisah dari catatan QC dan catatan selisih, dan dikirim di luar `entries` checklist. RMA yang tidak dicentang jadi tetap bisa punya catatan tanpa dianggap sudah dicek. Riwayat di detail RMA dibaca dari audit log supaya catatan kedatangan sebelumnya tidak hilang.
  - Daftar Checklist SC baru dirender di browser, karena draftnya tidak ada di server dan menyebabkan error hydration saat refresh.

- **[2026-12-27] Milestone: Putaway Berbasis Scan & Bin Tanpa Kapasitas (Issue #101)**:
  - Halaman Stock Control & Storage menjadi Putaway (`/putaway`, alamat lama diarahkan). Scan RMA dan rak dalam urutan apa pun, dikumpulkan di daftar, lalu disimpan sekali. Tabel Daftar RMA di Stock Control dihapus. Label rak bisa dicetak dari Storage Config.
  - **ADR:** aturan scan ada di `applyScan` (`src/lib/putaway.ts`), murni dan tanpa mode. Rak yang di-scan saat ada barang menunggu mengisi barang itu dan tidak menjadi bin aktif, supaya RMA berikutnya tidak ikut masuk diam-diam. Tampilan handheld nanti memakai aturan yang sama.
  - **ADR:** bin tidak punya batas kapasitas, karena ukuran barang retur berbeda-beda. Kolom `capacity` dihapus dan yang ditampilkan hanya jumlah unit. Penempatan otomatis di Packer memakai bin Outbound Staging pertama.
  - **ADR:** kode bin di sistem mengikuti label rak, jadi prefix Keep PO menjadi `KPO`. Audit log lama tetap memuat `PO-...`.
  - AWB bersama diperiksa terhadap semua RMA, bukan hanya yang sedang antre, karena paket yang dipegang petugas bisa salah satu RMA yang belum diterima SC.
  - **Belum:** kode rak Keep WH dan MP International perlu dikonfirmasi ke gudang, tampilan handheld, dan pendaftaran banyak bin sekaligus.

- **[2026-12-27] Milestone: Notifikasi Cetak Surat Jalan Inbound → QC (Issue #103)**:
  - Setelah QC menekan Selesai Terima, semua Operator melihat kartu pengingat di pojok kanan bawah sampai surat jalannya dicetak. Manifest History menampilkan pencetak pertama dan waktunya.
  - **ADR:** notifikasi tidak punya tabel sendiri. Daftarnya dibaca dari `QcHandoverManifest` (`needsPrint` dan `printedAt` kosong), jadi tidak bisa berbeda dari keadaan manifestnya. Manifest lama dan manifest yang semua paketnya ditolak tetap `needsPrint = false`.
  - **ADR:** kartu mengambil data tiap 30 detik selama tabnya terlihat (`src/components/layout/print-notifications.tsx`), tanpa WebSocket atau SSE. Batas yang dibutuhkan hanya 1 menit.
  - **ADR:** cetak dicatat dari event `beforeprint`, supaya tombol Cetak dan Ctrl+P sama-sama tercatat. Browser tidak memberi tahu kalau dialognya dibatalkan, jadi cetak yang batal tetap tercatat. Hanya cetak pertama yang disimpan, beserta audit log `SURAT_JALAN_PRINTED`.
  - Tombol di kartu tidak mengambil fokus dari kolom scan, supaya Enter dari scanner tidak menekannya.
  - **Belum:** notifikasi untuk surat jalan lain, termasuk QC → SC.

- **[2026-12-27] Milestone: Peran untuk Aksi Operasional (Issue #105)**:
  - Serah terima, checklist SC, putaway, Packer, Outbound, dan unggah foto QC dibatasi per peran di API (403) dan di tampilan. Semua peran tetap bisa melihat, mencari, export, dan mencetak.
  - **ADR:** aturannya hanya ada di `src/lib/permissions.ts`. Route memakai `requireAction`, tampilan memakai `useCanPerform` dan `ActionNotice` (`src/components/ui/action-gate.tsx`). Aksi operasional baru ditambahkan di sana.
  - **ADR:** peran dan status aktif dibaca ulang dari database di callback `jwt` (`src/lib/auth.ts`) setiap kali sesi dibaca. Perubahan peran berlaku tanpa login ulang, dan akun yang dinonaktifkan langsung keluar. Biayanya satu query tambahan per pembacaan sesi.
  - **ADR:** checklist dan selisih SC tidak lagi bisa dikerjakan QC lain. Penerima di Packer dan Outbound hanya Operator atau Warehouse Lead.
  - `POST` dan `PATCH /api/inbound` dihapus bersama form registrasi lama, karena tidak dipakai dan bisa membatalkan RMA tanpa alasan.
  - **Belum:** peran terpisah untuk Stock Control, Packer, dan Outbound, serta fitur pembatalan RMA.

- **[2026-12-27] Milestone: Pesan Error Database Tidak Tampil ke User (Issue #107)**:
  - Error database, library, atau sistem dibalas dengan pesan umum milik route dan status 500. Pesan aturan bisnis dan validasi tetap tampil utuh. Detail teknisnya hanya ada di log server.
  - **ADR:** yang diteruskan ke user hanya pesan Zod dan `throw new Error('...')` biasa (`src/lib/error-message.ts`). Error turunan dan error yang membawa `code` dianggap tak terduga, jadi jenis error baru otomatis tersaring. Pesan untuk user harus ditulis dengan `throw new Error`, bukan class turunan.
  - **ADR:** route tidak membaca `error.message` sendiri, tetapi memakai `errorResponse` (`src/lib/api-session.ts`). Error yang dibungkus ulang menyertakan `cause`, supaya penyebab aslinya tercatat di log dan statusnya tetap benar.

- **[2026-12-28] Milestone: Paket Susulan Setelah RMA Selesai (Issue #109)**:
  - Hasil QC kedatangan baru pada RMA `SETTLED` membuka RMA kembali ke `GRADED`, untuk tujuan storage maupun kirim keluar. RMA kembali `SETTLED` setelah barangnya tersimpan, keluar, atau dinyatakan hilang. Perubahannya dicatat sebagai `STATUS_CHANGE` di audit log.
  - **ADR:** status setelah penilaian QC ditentukan di satu tempat, `RmaStateMachine.statusAfterInspection`, untuk penilaian pertama, QC ulang, dan kedatangan baru. Itu satu-satunya jalur keluar dari `SETTLED`.
  - **ADR:** barang yang dinilai lagi setelah disimpan dianggap belum selesai sampai disimpan ulang (`isItemFinished` di `src/lib/order-settlement.ts`), walaupun masih tercatat di rak lama. Tanpa ini, BAC untuk susulan berikutnya menutup RMA yang barangnya masih menunggu putaway.
  - Pesan scan Putaway memakai aturan status yang sama dengan antreannya (`PUTAWAY_STATUSES` dan `putawayBlock` di `src/lib/putaway.ts`).
  - Upload Excel RL melewati barang yang sudah punya pengganti. Tanggal pickup yang sudah lewat ditolak menurut WIB, kecuali tanggal lama tiket yang tidak diubah.
  - **ADR:** jenis foto QC ditentukan dari byte pembuka file (`src/lib/qc-photo.ts`), karena jenis yang dikirim browser hanya mengikuti nama file.
  - **Belum:** barang ber-BAC setelah ditolak Packer yang datang lagi, dan data lama yang terlanjur berhenti di putaway. Data lama bisa dibuka lewat tiket QC Ulang.

- **[2026-12-28] Milestone: Menu dan Halaman per Peran (Issue #111)**:
  - Setiap peran hanya melihat menu dan membuka halaman yang dipakainya bekerja. Warehouse Lead membuka semuanya kecuali tiga halaman admin, dan Audit Trail hanya untuk Warehouse Lead dan Super Admin. Ini mengganti keputusan #105 bahwa semua peran bisa melihat semua halaman.
  - **ADR:** daftar halaman dan perannya ada di `PAGES` (`src/lib/permissions.ts`), dipakai sidebar, pemeriksaan halaman, dan tautan.
  - **ADR:** halaman dashboard diekspor lewat `withPageAccess` (`src/components/ui/page-access.tsx`), bukan diperiksa di layout. Next.js tetap menjalankan halaman dan mengirim isinya ke browser walaupun layout tidak menampilkannya. Halaman yang tidak dibungkus membuat unit test gagal.
  - Tautan ke halaman yang mungkin tertutup memakai `PageLink` atau `useCanOpenPage` (`src/components/ui/action-gate.tsx`).
  - **Belum:** API yang hanya membaca data belum dibatasi per peran, dan tab di dalam halaman belum disembunyikan.

- **[2026-12-28] Milestone: QC Ulang Mengikuti Proses Lapangan (Issue #113)**:
  - RL hanya bisa meminta QC Ulang untuk barang yang sudah dinilai dan tersimpan di rak. SC mengambil barang per tiket dengan scan di Antrean Tiket SC, menyerahkannya ke satu petugas QC, dan surat jalannya langsung bisa dicetak tanpa kartu notifikasi. QC men-scan terima, mengisi form kosong bernama `Form QC n (QC Ulang)`, lalu barang keluar lewat QC → Stock Control atau QC → Packer seperti barang baru.
  - Barang yang tidak ada di rak, tidak sampai ke QC, atau hilang di QC sebelum dinilai masuk Investigasi (`InvestigationSource`). Tiket lain tetap jalan.
  - **ADR:** satu putaran QC ulang adalah satu baris `ReturnShipment` berjenis `RE_QC` dengan `reQcSeq` per RMA, dibuat saat SC menyerahkan barang. Penerimaan, hasil QC, dan serah terima ke SC-nya tercatat sendiri tanpa menimpa kedatangan sebelumnya. Query yang menghitung paket datang wajib mengecualikan jenis ini.
  - **ADR:** tiket QC Ulang selesai saat QC pertama kali menyimpan hasilnya. Edit hasil tidak menambah nomor form, dan versi lama tetap tersimpan sebagai riwayat. Form yang sudah digantikan putaran berikutnya terkunci.
  - **ADR:** nama form dan kedatangan hanya disusun di `src/lib/qc-form-name.ts`.
  - Alur khusus QC → SC untuk QC ulang dihapus. `ReQcManifest` arah itu tinggal untuk cetak ulang arsip lama.
  - Migrasi `20261228100100_re_qc_rounds_backfill` membuat putaran untuk tiket lama. Barang yang masih di tengah jalan bisa diselesaikan di alur baru.
  - **Belum:** isi per qty (pcs) dan halaman Task per peran.

- **[2026-12-28] Milestone: Isi per Qty (pcs) (Issue #115)**:
  - QC bisa mencatat isi per qty dan total pcs yang datang, misalnya `1 qty (6/12 pcs)`. Isian ini opsional dan tersembunyi untuk barang biasa. Isinya tampil di semua layar dan surat jalan yang menampilkan qty.
  - Isi yang kurang membuat Kelengkapan "Kurang", dan isi yang kurang atau lebih tidak pernah Grade A. Form paket susulan dan QC Ulang membawa isi per qty dari hasil sebelumnya, sedangkan total pcs dihitung ulang.
  - Checklist SC punya jenis selisih "Isi beda". SC tidak wajib menghitung isinya, tetapi penyelesaian selisih untuk barang yang isinya dicatat wajib menyertakan hitungan pcs yang sama dengan data QC.
  - **ADR:** qty tetap satuan untuk bin, checklist, Packer, dan Inventory. Pcs hanya keterangan. Label "pcs" atau "unit" untuk qty tidak dipakai lagi, dan teksnya hanya disusun di `src/lib/units.ts`.
  - **ADR:** `pcsPerQty` dan `physicalPcs` disimpan di `InspectionRecord` dan disalin ke `ReturnItem`, sama seperti qty fisik. Layar membaca dari barang, riwayat membaca dari hasil QC. Total pcs berlaku untuk seluruh qty, bukan per box, termasuk yang datang di kedatangan sebelumnya.
  - **ADR:** surat jalan memakai qty dan isi saat barang diserahkan (`countAt` di `src/lib/surat-jalan.ts`), supaya cetak ulang tidak berubah setelah QC mengoreksi hasilnya.
  - **ADR:** centang "cocok" menyertakan isi yang dilihat SC. Paket susulan bisa mengubah isinya saat checklist masih terbuka, dan centang lama ditolak.
  - **Belum:** isi per qty dari master data atau Excel, rincian per box, dan halaman Task per peran.

- **[2026-12-28] Milestone: Halaman Task (Issue #117)**:
  - Setiap peran punya halaman `/tasks` berisi pekerjaan yang sedang menunggu perannya, dengan jumlah dan umur yang paling lama. Satu klik membuka tab tempat mengerjakannya. Warehouse Lead dan Super Admin melihat "Perlu keputusan" paling atas, lalu Task semua peran.
  - **ADR:** Task tidak punya tabel sendiri dan tidak punya aturan antrean sendiri. `src/services/task-service.ts` membaca service yang dipakai halaman tujuannya, dan syarat "bisa dikerjakan" ditulis sekali di `src/lib/` untuk keduanya. Pekerjaan baru didaftarkan di `src/lib/tasks.ts`, lalu diberi sumber di service itu. Unit test gagal kalau sumbernya belum ada atau halamannya tertutup untuk perannya.
  - **ADR:** aturan Pending QC Queue pindah dari komponen ke `src/lib/qc-queue.ts`. Hasil QC yang dibuka untuk revisi dari Investigasi sekarang ikut tampil di antrean itu, sebelumnya hanya bisa dicapai dari tab Investigasi.
  - **ADR:** tiket RL hanya bisa dikerjakan kalau posisi barangnya "Tersimpan di rak" (`positionOf`), sama untuk Task, Antrean Tiket SC, dan pemeriksaan di server. Sebelumnya barang di bin transit atau yang menunggu putaway ulang masih bisa diserahkan ke Packer atau direlokasi.
  - **ADR:** halaman dan angka di menu dimuat ulang tiap 30 detik selama tabnya terlihat. Tombol back menampilkan isi lama dari cache browser, jadi `AutoRefresh` memuat ulang isi yang sudah pernah tampil (`renderedAt`).
  - Manifest Inbound → QC yang belum selesai, surat jalan yang belum dicetak, dan tiket RL yang masih aktif selalu dimuat di halamannya walaupun sudah lama. Daftar Manifest Masuk di Packer tidak lagi dibatasi 50.
  - Tab Belum Ada Instruksi di Reverse Logistic punya filter Sudah dinilai QC.
  - **Belum:** Task per orang, peran terpisah untuk SC, Packer, dan Outbound, Selisih di Task QC, serta pengingat jadwal pickup.

- **[2026-12-29] Milestone: Box Tanpa Nomor PKG, Tujuan di Packer, dan HOLD Lepas Otomatis (Issue #119)**:
  - Box hasil packing dikenali dari No RMA isinya dengan urutan `1/3`, `2/3`, `3/3`. Nomor PKG tidak lagi tampil di halaman, pesan, export Excel, maupun surat jalan. Di Outbound, scan No RMA atau AWB keluar salah satu isinya memilih seluruh box.
  - Tabel Packer menampilkan Tujuan dan Asal (Dari QC atau Dari SC) dengan lebar kolom tetap. Di surat jalan ke Outbound dan ke kurir, sel koli dan berat satu box digabung, dan urutannya ada di kolom Isi Box.
  - Barang yang belum punya instruksi RL boleh satu box dengan RMA lain bila tujuannya sama menurut keputusan QC. Ini mengubah aturan koli dari #47.
  - Barang yang HOLD di Outbound menjadi Siap Kirim saat RL membuat instruksi kirim, lewat form maupun upload. Tombol lepas manual tinggal untuk barang yang sudah HOLD sebelumnya.
  - **ADR:** `packageCode` dan `Koli.code` tetap menjadi kunci internal, tanpa migrasi. Audit log baru mencatat `boxRmaNumbers`. Nomor PKG lama masih bisa dicari di Manifest History, termasuk untuk surat jalan Packer → Outbound yang sebelumnya tidak ikut terindeks.
  - **ADR:** aturan isi box, urutan RMA, dan sebutan box hanya ada di `src/lib/koli.ts`. Urutan dihitung dari seluruh isi box, bukan dari barang yang sedang tampil. Tujuan dan asal barang hanya disusun di `src/lib/ship-out.ts`.
  - **ADR:** pembuatan tiket RL dan konfirmasi terima Outbound mengunci RMA yang sama sebelum membaca statusnya. Tanpa kunci, keduanya bisa saling melewatkan dan barangnya tertinggal HOLD walaupun instruksinya sudah ada.
  - **Belum:** rekap SC di halaman Storage, penanda RMA yang masih satu box di storage, dan membongkar box yang sudah dikemas.

- **[2026-12-29] Milestone: Rekap Stock Control di Halaman Storage (Issue #121)**:
  - Storage punya tab Rekap dengan pilihan Available, Out, dan All, pengganti rekap Excel. Barang yang sudah keluar tetap tampil dengan tanggal keluar, PIC Out, dan Keterangan. Isinya bisa di-export ke Excel mengikuti filter di layar.
  - Barang masuk rekap saat checklist SC cocok atau selisihnya selesai. Barang keluar saat diserahkan ke Packer, diserahkan ke QC untuk QC Ulang, dipindah storage, atau dinyatakan hilang saat picking.
  - PIC In dan PIC Out default-nya akun yang login dan bisa diganti Operator atau Warehouse Lead lain. Yang menyerahkan barang ke SC tidak bisa menjadi PIC In. Audit log tetap mencatat akun yang login.
  - **ADR:** tabel `stock_control_stays` berisi satu baris per periode di SC, bukan diturunkan dari audit log, karena PIC bisa berbeda dari akun yang login dan rekapnya perlu dicari per tanggal. `activeKey` yang unik menjamin satu barang hanya punya satu periode terbuka.
  - **ADR:** qty, isi (pcs), dan storage disimpan sebagai salinan. Hasil QC Ulang dan bin yang dihapus tidak mengubah baris lama.
  - **ADR:** tabel ini hanya ditulis lewat `src/services/stock-control-service.ts`, di transaksi yang sama dengan kejadiannya.
  - Migrasi membuat satu baris per barang lama berisi periode terakhirnya di SC. Qty-nya memakai qty sekarang.
  - **Belum:** penanda RMA yang masih satu box di storage, PIC tanpa akun WRMS, serta Order ID dan Order Item sebagai dua kolom.

- **[2026-12-29] Milestone: Penanda RMA yang Masih Satu Box di Stock Control (Issue #123)**:
  - RMA yang masih satu box fisik di Stock Control bertanda `Box 1/3`, `2/3`, `3/3` di Serahkan ke SC, Checklist SC, Putaway, Storage, Reverse Logistic, Antrean Tiket SC, dan Packer. RMA yang datang satu box dari kurir dan diserahkan bersama otomatis bertanda, dan QC bisa mengubahnya.
  - Satu box selalu diproses utuh: satu scan atau centang memilih seluruh isinya, dan server menolak putaway, relokasi, serah ke Packer, dan ambil QC Ulang yang tidak lengkap. Relokasi satu box menutup semua tiketnya.
  - Instruksi RL harus mencakup seluruh isi box dengan jenis, tujuan, logistik, dan bin yang sama. Kalau hanya sebagian yang dikirim, seluruh box dibuatkan QC Ulang, lalu yang dikirim lanjut ke Packer dan sisanya kembali ke SC.
  - Operator dan Warehouse Lead bisa membetulkan tanda di Checklist SC dan Storage. Perubahannya tercatat di audit log.
  - **ADR:** tanda box disimpan sebagai kunci bersama `ReturnItem.scBoxId`, tanpa tabel dan tanpa nomor. Terpisah dari `ReturnShipment.boxId` (box dari kurir) dan `Koli` (box kiriman), karena isi box di SC bisa berbeda dari keduanya.
  - **ADR:** semua isi satu box selalu berada di tahap dan tempat yang sama. RMA yang keluar dari jalur itu (Selisih, tidak ditemukan, dialihkan ke ship-out, dikembalikan Packer, dibawa ke QC, sudah dikemas) dilepas dari box di transaksi yang sama, supaya tidak menahan RMA lain. Box yang tinggal satu RMA tidak bertanda.
  - **ADR:** kolom ini hanya ditulis lewat `src/services/sc-box-service.ts`, dan aturannya ada di `src/lib/sc-box.ts`. Service itu tidak boleh mengimpor `inventory-service` atau `investigation-service`, karena keduanya bergantung balik kepadanya.
  - **ADR:** putaran QC Ulang menyimpan box asalnya di `ReturnShipment.boxId`, supaya isian awal saat kembali ke SC memakai jalur yang sama dengan box dari kurir.
  - Paket susulan tidak mengubah tanda box barang utamanya, yang masih di rak. Putaway ulangnya harus ke bin box itu.
  - Barang yang sudah tersimpan sebelum migrasi ini tidak bertanda. SC bisa menandainya di Storage.
  - **Belum:** tanda box di surat jalan QC → SC dan di export Rekap, serta QC Ulang untuk sebagian isi box.

- **[2026-12-29] Milestone: Tanda Satu Box di Surat Jalan QC → SC dan Export Rekap (Issue #125)**:
  - Surat jalan QC → SC punya kolom Isi Box (`1/3`, `2/3`, `3/3`) dan menulis RMA satu box berurutan. Kolomnya hanya muncul kalau ada RMA yang satu box di manifest itu.
  - Export Rekap mendapat kolom Isi Box dan RMA Satu Box di paling kanan, untuk barang yang masih di SC. Isi RMA Satu Box sama di setiap baris box itu, supaya bisa difilter di Excel.
  - **ADR:** surat jalan memakai isi box saat SC menyelesaikan checklist, yang dicatat sebagai `boxRmaNumbers` di audit log `SC_VALIDATION_MATCHED`. `ReturnItem.scBoxId` tidak dipakai karena berubah setelah barang dipindah atau keluar, sedangkan cetak ulang harus sama dengan aslinya.
  - RMA yang ditahan karena selisih tidak dihitung sebagai isi box. Manifest yang checklist-nya selesai sebelum perubahan ini dicetak tanpa kolom Isi Box.
  - **Belum:** tanda box di surat jalan SC → Packer dan SC → QC, serta riwayat isi box untuk barang yang sudah keluar di Rekap.

- **[2026-12-30] Milestone: Tampilan Baru Halaman Task (Issue #127)**:
  - Halaman Task punya tiga kartu ringkasan (Total Antrean, Menunggu Terlama, Selesai Hari Ini) dan satu kartu per pekerjaan dengan ikon, penjelasan, dan tombol Kerjakan.
  - Waktu tunggu ditulis "25 menit lalu", "3 jam lalu", atau "2 hari lalu" dengan warna netral, karena SLA tiap proses belum ditentukan. Sebelumnya "paling lama < 1 jam" terbaca seperti batas waktu.
  - Di setiap kelompok, yang paling lama menunggu ada di atas. Ini mengganti urutan alur barang dari #117.
  - **ADR:** Selesai Hari Ini dihitung dari audit log sejak 00:00 WIB, tanpa tabel baru. Aksi yang menyelesaikan tiap pekerjaan didaftarkan sebagai `finishedBy` di `src/lib/tasks.ts`, dan hanya akun dengan peran itu yang dihitung, karena aksi yang sama bisa dilakukan peran lain. Aksi yang sama pada data yang sama dihitung sekali per hari.
  - Satuannya mengikuti catatan audit log, jadi terima satu manifest di Packer dihitung per barang.
  - **Belum:** SLA per proses, penanda terlambat, dan Task per orang.

- **[2026-12-30] Milestone: Riwayat Task yang Sudah Selesai (Issue #129)**:
  - Halaman Task punya tab Menunggu dan Riwayat (`/tasks?tab=history`). Riwayat berisi pekerjaan yang selesai dalam 7 hari terakhir: nama pekerjaan, petugas, nomor manifest, jumlah RMA, dan waktunya. Barisnya bisa dibuka untuk melihat nomor RMA.
  - Kartu Selesai Hari Ini dari #127 dihapus, karena menghitung tiap langkah dan satuannya tidak seragam.
  - **ADR:** Riwayat dibaca dari audit log tanpa tabel baru, lewat `src/services/task-history-service.ts`. Satu baris per manifest, atau per petugas per hari untuk pekerjaan tanpa manifest, supaya serah terima 100 RMA tidak menjadi 100 baris.
  - **ADR:** `finishedBy` di `src/lib/tasks.ts` sekarang memetakan aksi audit log ke namanya di Riwayat. Pekerjaan baru yang tidak mendaftarkan aksinya tidak akan muncul di sana, dan unit test gagal kalau kosong.
  - Pekerjaan yang dikerjakan Lead hanya tampil di Riwayat Lead dan Super Admin.
  - **Belum:** pencarian, filter tanggal, dan export Riwayat.

- **[2026-12-31] Milestone: Laporan Harian (Issue #131)**:
  - Halaman `/daily-report` menampilkan Inbound, Done QC, Re-QC, Pending QC, Investigasi, Stock Control, dan Outbound per hari, minggu, atau bulan. Semua peran bisa membukanya, angkanya bisa diklik untuk melihat nomor RMA-nya, dan isinya bisa di-export ke Excel.
  - Dua grafik dengan tanggal yang sejajar: Inbound, Done QC, dan Outbound, lalu stok di Stock Control di akhir periode yang sama. Skalanya dipisah, karena stok bisa jauh lebih besar dari barang yang bergerak.
  - Inbound, Done QC, dan Pending QC dihitung per paket, sama dengan Register Inbound. Setelah QC yang diproses adalah barangnya, jadi kolom lain dihitung per RMA.
  - Pending QC, Investigasi, dan stok adalah sisa di akhir periode, jadi tidak dijumlahkan. Barang yang sedang diinvestigasi tidak dihitung di Pending QC.
  - **ADR:** laporan dihitung dari waktu yang sudah tercatat, tanpa tabel rekap harian dan tanpa migrasi. Hari sebelum halaman ini ada ikut tampil, dan koreksi data langsung terbaca. Akibatnya angka hari yang sudah lewat bisa turun kalau sebuah paket diputuskan salah input atau belum sampai, sama seperti Register Inbound.
  - **ADR:** stok dibaca dari `stock_control_stays`, sumber yang sama dengan Rekap di Storage, jadi stok hari ini sama dengan Available di sana. Pindah storage tidak dihitung, sedangkan barang yang diambil untuk QC Ulang dihitung keluar lalu masuk lagi, supaya stok kemarin + masuk − keluar selalu sama dengan stok hari ini.
  - **ADR:** `src/services/daily-report-service.ts` hanya mengambil waktu kejadian, sedangkan semua aturan hitung ada di `src/lib/daily-report.ts` dan diuji tanpa database. Angka di tabel adalah panjang daftar RMA-nya.
  - **ADR:** waktu serah terima ke QC untuk paket yang ditolak dibaca dari audit log, karena penolakan mengosongkannya di kedatangan.
  - Periode sebelum kedatangan pertama yang tercatat tidak ditampilkan, supaya tidak terbaca sebagai hari sepi.
  - Barang yang keluar-masuk SC sebelum #121 hanya punya periode terakhirnya, jadi stok sebelum 29 Desember 2026 bisa sedikit lebih kecil dari yang sebenarnya.
  - **Belum:** hasil kerja per petugas, kebutuhan jumlah orang, nilai rupiah barang, dan posisi barang di Packer atau yang menunggu kurir.

- **[2026-12-31] Milestone: Barang Keluar lewat Packer Tidak Lagi Tercatat di Storage (Issue #133)**:
  - Barang di Stock Control yang paket susulannya diputuskan Send MP atau Send Cust sekarang pindah ke Out di Rekap saat QC menyerahkannya ke Packer. PIC Out-nya akun yang menyerahkan. Sebelumnya tetap Available, dan stok di Laporan Harian ikut kelebihan.
  - Daftar Siap Diserahkan di QC → Packer menyebut rak barang yang paket sebelumnya masih di Stock Control, atau "belum putaway".
  - Barang yang ditolak Packer lalu dinyatakan hilang (BAC) mengosongkan raknya dan membatalkan tiket RL-nya, sama seperti yang hilang saat diambil dari rak.
  - **ADR:** keluar dari Rekap dicatat di `createPackerHandoverWithinTx`, satu tempat untuk jalur SC dan jalur QC. Keterangannya dari `shipOutTarget`, aturan yang sama dengan kolom Tujuan di Packer: tiket RL dulu, lalu keputusan QC.
  - Tanpa migrasi. Data lama yang sudah terlanjur salah tidak diperbaiki.
  - **Belum:** tiket atau Task untuk SC mengambil barang dari rak saat paket susulannya diputuskan kirim.

- **[2027-01-01] Milestone: QC Meminta QC Ulang dari Paket Susulan (Issue #135)**:
  - Form paket susulan punya tombol Minta QC Ulang untuk QC, Warehouse Lead, dan Super Admin. Tiketnya langsung masuk Antrean Tiket SC, dan RL tetap melihatnya serta bisa membatalkannya sebelum barang diserahkan ke QC.
  - Selama tiketnya aktif, form susulan terkunci dengan keterangan "Menunggu barang pertama dari SC" dan tidak dihitung di Task QC. Form terbuka lagi kalau SC menolak atau RL membatalkan.
  - Hasil QC Ulang berlaku juga untuk paket susulan yang sudah di-scan terima QC saat hasilnya disimpan. Paketnya keluar dari Pending QC Queue, tidak bisa diisi lagi, dan dihitung selesai QC di Laporan Harian. Sebelumnya form itu menggantung, atau hasilnya menimpa hasil QC Ulang.
  - Untuk barang satu box, permintaannya membuat tiket semua RMA di box itu sekaligus.
  - Task "Tiket baru dari RL" menjadi "Tiket baru", dan "Alasan RL" menjadi "Alasan QC Ulang", karena tiketnya tidak selalu dari RL lagi.
  - **ADR:** QC Ulang dari paket susulan tidak butuh persetujuan RL, karena barangnya hanya pindah dari SC ke QC dan belum dikirim. QC hanya bisa meminta untuk barang di paket susulan yang sudah di-scan. Jenis tiket lain tetap milik RL.
  - **ADR:** "sudah dinilai bersama" tidak disimpan sebagai kolom. Statusnya dihitung dari waktu scan terima susulan dan `RlInstruction.qcDoneAt` di `src/lib/re-qc-coverage.ts`, jadi tanpa migrasi dan form lama yang menggantung ikut selesai. Padanan SQL-nya untuk antrean dan laporan ada di `src/services/re-qc-coverage-service.ts`, dan keduanya harus diubah bersamaan.
  - **ADR:** form QC Ulang mengirim daftar susulan yang dilihat petugas. Kalau ada yang di-scan saat form terbuka, penyimpanan ditolak, supaya tidak ada paket yang dianggap selesai tanpa ikut dihitung.
  - **Belum:** QC membatalkan permintaannya sendiri, dan paket susulan yang terkunci saat barang pertamanya dinyatakan hilang (BAC).

- **[2027-01-01] Milestone: Kedatangan Pertama Selalu Tercatat (Issue #137)**:
  - RMA data contoh dan RMA yang diterima sebelum ada `ReturnShipment` tidak punya baris kedatangan pertama. Saat datang lagi, paket susulannya tercatat sebagai kedatangan nomor 1, lalu hilang dari Pending QC Queue dan menggantikan baris pertamanya di Register Inbound.
  - Inbound sekarang mencatat kedatangan pertamanya dulu sebelum menerima paket yang datang lagi. Data contoh juga dibuat dengan baris kedatangan.
  - **ADR:** baris kedatangan dari data `ReturnOrder` dibentuk di satu tempat, `src/lib/first-arrival.ts`, dan dipakai Inbound, Ditolak QC, QC Ulang, serta data contoh. Kolom kedatangan baru yang ada di kedua tabel harus ditambahkan di sana, dan unit test gagal kalau terlewat.
  - Migrasi membetulkan RMA yang sudah terlanjur salah. Waktu dan manifest serah terima ke QC yang asli dibaca dari audit log, karena serah terima paket berikutnya menimpanya di `return_orders`.
  - Register Inbound bisa dicari dengan No RMA atau AWB. Pencariannya mencakup semua tanggal, karena RMA yang sama bisa datang di hari berbeda, dan ikut dipakai Export Excel. Yang tampil paling banyak 500 kedatangan terbaru.
  - **Belum:** stok barang dari kedatangan kedua masih menimpa stok kedatangan pertama kalau storage-nya berbeda.

- **[2027-01-01] Milestone: Stok Terpisah per Kedatangan (Issue #139)**:
  - Paket susulan sekarang punya barang sendiri sejak hasil QC-nya pertama disimpan. Qty, storage, dan tujuannya tidak lagi menimpa barang yang datang lebih dulu. RMA1 yang ada di Keep Log lalu datang lagi dan masuk Notmatch tercatat di dua storage.
  - Form paket susulan menghitung isi paket itu saja, dan menanyakan Isi paket: Produk utama, Kelengkapan, atau Lainnya. Jawabannya tampil di bawah No RMA di layar SC, Putaway, Storage, RL, Packer, dan Outbound.
  - Satu RMA tidak bisa punya dua stok di jenis storage yang sama. QC yang memilih storage yang sudah terisi diarahkan ke Minta QC Ulang dari pesan itu juga. Putaway dan Relokasi ikut menolak.
  - Tiket QC Ulang hanya menunggu dan menyatukan form yang memintanya. QC Ulang dari RL tidak lagi mengunci atau menutup form susulan.
  - Paket susulan yang diputuskan Send MP atau Send Cust masuk Packer sendiri. Barang yang sudah di rak tetap Available, jadi keterangan rak di Siap Diserahkan (Issue #133) dihapus.
  - Kalau kode yang di-scan cocok dengan beberapa barang, petugas memilih barangnya. File upload RL punya kolom Storage, hanya wajib untuk RMA yang punya lebih dari satu stok.
  - Stok di Laporan Harian dihitung per barang, sama dengan Available di Rekap.
  - **ADR:** satu baris `ReturnItem` untuk satu barang fisik. `arrivalId` mencatat kedatangan yang membawanya, kosong untuk barang dari kedatangan pertama. Baris susulan dibuat saat hasil QC disimpan, bukan saat paket diterima, karena sebelum dinilai belum diketahui isinya.
  - **ADR:** barang yang disatukan tidak dihapus. Barisnya diberi `mergedIntoId`, lalu dikeluarkan dari semua antrean dan stok. Form yang menunggu dicatat di `mergeTicketId` pada kedatangannya, bukan disimpulkan dari urutan waktu seperti di Issue #135.
  - **ADR:** aturan storage sama ada di `src/lib/same-storage.ts` dan dipakai form, service QC, putaway, serta Relokasi. Yang dihitung termasuk storage yang baru direncanakan, supaya dua barang yang belum di rak tidak berakhir di tempat yang sama.
  - Migrasi tidak mengubah qty, stok, atau status. Paket susulan yang dulu dinilai bersama QC Ulang ditautkan ke tiketnya. RMA yang stoknya sudah terlanjur tertimpa tidak dipisah lagi.
  - **Belum:** menyatukan dua barang yang keduanya masih di QC. Barang pertama harus sampai di rak dulu, baru bisa diminta QC Ulang.

- **[2027-01-02] Milestone: RL Memilih Barang dari Stok, Preview, lalu Submit (Issue #141)**:
  - Barang yang masuk stok tidak lagi menjadi Task RL. RL memeriksa stok sendiri dan memutuskan kapan membuat instruksi. Task RL tinggal berisi barang di jalur Packer atau Outbound yang belum punya instruksi, dan tiket RL yang ditolak SC.
  - Halaman Reverse Logistic punya tab Pilih Barang (filter per storage, pencarian, pilih semua), Upload Excel, dan Daftar Tiket. Tab Belum Ada Instruksi dihapus.
  - Halaman baru `/reverse-logistic/preview`: jenis instruksi diisi sekali untuk semua barang, daftarnya diperiksa, lalu di-submit. Tiket baru dibuat setelah submit.
  - AWB keluar diisi per RMA. Sebelumnya satu AWB dipakai untuk semua barang yang dicentang, lalu ditolak saat serah ke kurir. AWB yang sama untuk RMA berbeda sekarang ditolak sejak submit, termasuk dari Upload Excel.
  - **ADR:** Task dan filter Butuh instruksi membaca `RlInstructionService.getUrgentItems`, dengan aturan di `needsInstruction`, supaya jumlahnya selalu sama. Permintaan QC Ulang dari QC yang ditolak SC tidak dihitung, karena sudah kembali ke antrean QC.
  - **ADR:** pilihan barang dan isian instruksi disimpan di provider pada `reverse-logistic/layout.tsx`, bukan di URL, karena bisa ratusan barang. Pilihan bertahan antar filter, halaman, dan Preview, tetapi hilang saat halaman dimuat ulang atau RL pindah menu.
  - **Belum:** nama tujuan berbeda per RMA dalam satu submit. Sementara ini lewat Upload Excel.

- **[2027-01-02] Milestone: Storage Per Bin dalam Satu Tabel, Tanpa Staging (Issue #143)**:
  - Tab Per Bin langsung menampilkan semua bin storage dalam satu tabel. Kartu tipe bin diganti tombol filter berisi nama dan qty, yang ada isinya lebih dulu.
  - Inbound Staging, QC Area, dan Outbound Staging tidak tampil lagi, termasuk saat kodenya dicari, karena isinya bukan stok yang sudah di-putaway SC. Inbound Staging dan QC Area memang tidak pernah diisi. Barang di Outbound Staging dilihat di Packer dan Inventory.
  - Isi bin terbuka tepat di bawah barisnya, dan asal paket susulan tampil di bawah No RMA. Kode rak yang di-scan langsung membuka isinya.
  - **ADR:** filter, kata kunci, dan bin yang terbuka disimpan di URL dan dihitung oleh `selectBins` di `src/lib/storage.ts`, jadi halamannya tetap server component tanpa state. Parameter `bin` yang kosong berarti isinya sengaja ditutup, karena hasil pencarian tunggal terbuka sendiri.
  - **ADR:** bin staging hanya dihapus dari tampilan, tanpa migrasi, karena Outbound Staging masih diisi alur Packer. Yang termasuk staging mengikuti `TRANSIT_BIN_TYPES`, aturan yang sama dengan Putaway dan Dashboard.
  - **Belum:** tiket Relokasi RL masih menerima bin staging sebagai tujuan. Stok yang dipindah ke sana hilang dari tab Per Bin dan dari Pilih Barang RL, padahal masih Available di Rekap.

- **[2027-01-02] Milestone: Relokasi Hanya ke Rak Penyimpanan (Issue #145)**:
  - Tiket Relokasi tidak bisa lagi menunjuk Inbound Staging, QC Area, atau Outbound Staging. Sebelumnya stok yang dipindah ke sana hilang dari tab Per Bin dan dari Pilih Barang RL, padahal masih Available di Rekap.
  - Pilihan Bin tujuan di Preview hanya berisi rak. Submit dan Upload Excel menolak bin staging beserta alasannya.
  - SC tidak bisa mengeksekusi tiket yang terlanjur menunjuk bin staging. RL membatalkannya, lalu membuat yang baru.
  - **ADR:** aturan "bukan rak penyimpanan" (`binProblem`) pindah dari Putaway ke `src/lib/storage.ts`, supaya bisa dipakai Relokasi tanpa saling impor. Syarat bin tujuan ada di `relocationProblem` (`src/lib/rl-instruction.ts`), satu aturan untuk pembuatan tiket dan Upload Excel.
  - Tanpa migrasi.
