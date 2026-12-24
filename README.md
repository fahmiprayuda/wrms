# 📦 WRMS — Warehouse Return Management System

Platform manajemen retur gudang (*reverse logistics*) enterprise-grade, dibangun untuk mensimulasikan dan menyelesaikan masalah nyata di operasional gudang retur e-commerce skala besar — mulai dari serah terima kurir, QC/grading barang, disposisi (restock/clearance/scrap/return-to-merchant), penyimpanan storage, sampai penjadwalan pengeluaran barang oleh tim Reverse Logistics (RL).

Project ini lahir dari pengalaman nyata menangani retur gudang e-commerce secara manual (Excel-based), lalu ditransformasikan jadi sistem terstruktur, auditable, dan siap-produksi.

---

## 🎯 Latar Belakang

Proses retur gudang yang masih manual (dicatat di Excel) punya banyak kelemahan: data gampang korup, rawan human error, susah di-audit, dan nggak scalable. WRMS dibangun untuk menggantikan proses itu dengan sistem yang:

- **Auditable** — setiap perubahan status tercatat di Audit Log, tidak bisa diubah/dihapus.
- **Konsisten** — transaksi database bersifat ACID, tidak ada kondisi data "setengah jadi".
- **Sesuai alur bisnis nyata** — mendukung 3 model kepemilikan barang berbeda (1P, 3P/Marketplace, FBB) yang masing-masing punya aturan disposisi sendiri.
- **Role-based** — akses fitur dibatasi sesuai peran (Super Admin, Warehouse Lead, QC Inspector, Operator).

---

## 🏢 Model Bisnis yang Didukung

| Kode | Tipe Kepemilikan | Penjelasan | Alur Disposisi |
|---|---|---|---|
| **1P (TD)** | First-Party (milik gudang sendiri) | Barang dibeli & distok langsung oleh perusahaan. | Grade A → Restock. Grade B → Clearance/Bazaar. Grade C/D → Scrap/Klaim vendor. |
| **3P (CC)** | Pure Marketplace (dropship merchant) | Barang milik seller luar, dikirim langsung oleh seller. | Verifikasi fisik → Return to Merchant (RTM) atau Return to Customer, lewat tim Packer & Outbound. |
| **FBB (TC)** | Fulfillment by Platform (konsinyasi) | Barang milik seller, dititipkan & disimpan di gudang. | Grade A → Restock ke bin khusus merchant. Grade B/C/D → Karantina & notifikasi seller. |

---

## 🧩 Alur Proses Utama

```
Kurir datang (AWB/Resi)
   → Inbound (serah terima fisik + input data)
   → QC Inspection (grading A/B/C/D + kategori: Notmatch/Keep Log/Keep WH/Keep PO)
      ├─ Keputusan ship-out (Return to Merchant/Customer) → langsung ke antrean Packer
      └─ Keputusan lain → Handover ke Stock Control (SC)
            → Validasi fisik (qty & berat) + Putaway ke bin storage sesuai kategori
            → Barang diam di storage, menunggu jadwal RL
   → [Packer] Serah terima → Packing → Handover ke Outbound
   → [Outbound] Konfirmasi terima + reconciliation vs jadwal RL
      ├─ Cocok → Released, siap kirim ke kurir/logistik
      └─ Tidak cocok → HOLD (menunggu resolusi)
```

---

## ✨ Fitur / Modul

| Modul | Rute | Deskripsi |
|---|---|---|
| Dashboard | `/dashboard` | Ringkasan aktivitas gudang |
| Inbound | `/inbound` | Serah terima fisik kurir, riwayat manifest, handover ke tim QC |
| QC Inspection | `/inspection` | Pemeriksaan kualitas fisik & grading barang retur |
| QC Handover | `/qc-handover` | Serah terima QC → Stock Control (validasi fisik + putaway) dan QC → Packer |
| QC Result | `/qc-results` | Daftar hasil pemeriksaan QC & cetak label/form hasil QC |
| Stock Control & Disposition | `/disposition` | Eksekusi keputusan disposisi & penyimpanan bin gudang |
| Packer & Outbound | `/packer` | Serah terima barang ship-out: QC → Packer → Outbound |
| Reverse Logistic | `/reverse-logistic` | Tiket instruksi RL (cari atau upload Excel) dan daftar barang yang belum ada instruksi |
| Antrean Tiket SC | `/sc-tickets` | SC menerima atau menolak tiket instruksi RL |
| Outbound Holds | `/outbound-holds` | Monitoring barang yang di-HOLD karena tidak cocok jadwal RL |
| Inventory Bins | `/inventory` | Monitoring kapasitas rak & daftar barang per bin |
| Manifest History | `/manifests` | Arsip surat jalan & bukti serah terima antar checkpoint |
| Audit Trail | `/reports` | Catatan log aktivitas yang tidak dapat diubah |
| Master Data RMA *(Super Admin)* | `/master-data` | Data referensi eksternal RMA & SKU |
| QC Configuration *(Super Admin)* | `/qc-settings` | Pengaturan dinamis kategori & action tindak lanjut QC |
| Storage Bin Management *(Super Admin)* | `/storage-config` | Kelola bin storage: kategori, koordinat Zona-Rak-Level, kapasitas |

---

## 🏗️ Arsitektur & Pola Desain

- **Strategy Pattern** — rekomendasi disposisi otomatis berbeda untuk tiap tipe kepemilikan barang (1P/3P/FBB), tanpa if-else raksasa.
- **Finite State Machine** — siklus hidup status RMA (`RECEIVED → UNBOXED → UNDER_INSPECTION → GRADED → DISPOSITION_PENDING → SETTLED`) divalidasi ketat, mencegah lompatan status ilegal.
- **ACID Transaction** — setiap operasi yang menyentuh banyak tabel sekaligus (inbound, disposisi, putaway, handover) dibungkus `prisma.$transaction`, menjamin konsistensi data.
- **Zod Validation** — validasi input di setiap boundary (API route & service layer).
- **Immutable Audit Log** — semua perubahan status tercatat permanen, tidak bisa diedit/dihapus dari aplikasi.

---

## 🛠️ Tech Stack

| Layer | Teknologi |
|---|---|
| Framework | Next.js 16 (App Router + Turbopack), React 19, TypeScript |
| Styling | Tailwind CSS 4 |
| Database | PostgreSQL + Prisma ORM |
| Auth | NextAuth v5 (Credentials + JWT) |
| Validasi | Zod |
| Testing | Vitest + React Testing Library |
| Icon | lucide-react |

---

## 🚀 Instalasi & Menjalankan Secara Lokal

### 1. Clone & install dependencies
```bash
git clone <url-repo-ini>
cd wrms
npm install
```

### 2. Siapkan environment variables
Buat file `.env` di root project:
```env
DATABASE_URL="postgresql://user:password@localhost:5432/wrms"
AUTH_SECRET="isi-dengan-string-random-minimal-32-karakter"
```

### 3. Migrasi & seed database
```bash
npx prisma migrate dev
npm run db:seed          # data utama: akun, bin, contoh RMA
npm run db:seed-master   # data referensi RMA/SKU tambahan
npx tsx prisma/seed-bins.ts       # seed bin storage (idempotent, aman dijalankan ulang)
npx tsx prisma/seed-qc-options.ts # seed kategori & action QC
```

### 4. Jalankan development server
```bash
npm run dev
```
Buka [http://localhost:3000](http://localhost:3000).

---

## 👤 Akun Demo (hasil seed)

| Role | Email | Password |
|---|---|---|
| Super Admin | `admin@wrms.id` | `Password123!` |
| Warehouse Lead | `lead@wrms.id` | `Password123!` |
| QC Inspector | `qc@wrms.id` | `Password123!` |
| Operator | `operator@wrms.id` | `Password123!` |
| Reverse Logistic | `rl@wrms.id` | `Password123!` |

---

## 📜 Script yang Tersedia

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Jalankan development server |
| `npm run build` | Build untuk production |
| `npm run start` | Jalankan hasil build (production mode) |
| `npm run lint` | Jalankan ESLint |
| `npm run test` | Jalankan seluruh unit test (Vitest) |
| `npm run test:watch` | Jalankan unit test dalam mode watch |
| `npm run test:coverage` | Jalankan unit test dengan laporan coverage |
| `npm run db:migrate` | Jalankan migrasi Prisma |
| `npm run db:seed` | Jalankan seed utama |
| `npm run db:seed-master` | Jalankan seed data referensi RMA/SKU |
| `npm run db:studio` | Buka Prisma Studio (GUI database) |
| `npm run db:generate` | Generate ulang Prisma Client |

---

## 🧪 Testing

Project ini mengutamakan unit test di layer domain logic (service, validator, state machine, strategy pattern) — bukan mocking database, melainkan pure-logic testing agar cepat dan stabil.

```bash
npm run test
```

---

## 📂 Struktur Folder (Ringkas)

```
wrms/
├── prisma/
│   ├── schema.prisma          # Skema database (model, enum, relasi)
│   ├── seed.ts                 # Seed utama (akun, bin, contoh RMA)
│   ├── seed-bins.ts            # Seed bin storage (idempotent)
│   ├── seed-qc-options.ts      # Seed kategori & action QC
│   └── seed-master-data.ts     # Seed data referensi RMA/SKU
├── src/
│   ├── app/
│   │   ├── (dashboard)/        # Semua halaman utama (page per modul)
│   │   └── api/                # Route handler API
│   ├── components/             # Komponen UI per modul + komponen shared (ui/)
│   ├── constants/               # Konstanta & helper generator (nomor RMA, kode bin, dll)
│   ├── lib/                     # Konfigurasi auth, prisma client, validator Zod
│   ├── services/                 # Business logic (1 service per domain)
│   │   └── strategies/          # Strategy Pattern untuk disposisi per tipe kepemilikan
│   └── types/                   # Definisi tipe & enum domain
├── tests/                       # Unit test (mirror struktur src/)
├── PROJECT_HISTORY.md            # Riwayat milestone & Architecture Decision Record
└── AGENTS.md                     # Panduan konvensi kerja untuk AI coding agent
```

---

## 📖 Dokumentasi Tambahan

Riwayat lengkap keputusan arsitektur dan setiap milestone pengembangan didokumentasikan di [`PROJECT_HISTORY.md`](./PROJECT_HISTORY.md).

---

## 👨‍💻 Dibangun Oleh

Dikembangkan oleh **Fahmi Prayuda** — berangkat dari pengalaman langsung menangani operasional retur gudang, dibantu proses *AI-assisted development* untuk mempercepat desain arsitektur dan implementasi.
