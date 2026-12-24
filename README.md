# WRMS — Warehouse Return Management System

[![CI](https://github.com/fahmiprayuda/wrms/actions/workflows/ci.yml/badge.svg)](https://github.com/fahmiprayuda/wrms/actions/workflows/ci.yml)

Aplikasi web untuk mengelola retur barang di gudang e-commerce: dari kurir datang, pemeriksaan kualitas, penyimpanan, sampai barang keluar lagi.

Berangkat dari pengalaman menangani retur gudang yang dicatat di Excel: data mudah rusak, posisi barang sulit dilacak, dan tidak jelas siapa memegang barang terakhir.

![Dashboard WRMS](docs/screenshots/dashboard.png)

## Masalah yang dijawab

| Masalah di lapangan | Cara WRMS menanganinya |
|---|---|
| Barang hilang di antara dua tim | Setiap perpindahan memakai manifest dan penerima mengonfirmasi fisik |
| Aturan beda untuk tiap pemilik barang | Rekomendasi disposisi per tipe kepemilikan |
| Barang keluar tanpa perintah | Outbound menahan (HOLD) barang tanpa instruksi Reverse Logistic |
| Qty atau berat tidak sesuai | Stock Control memvalidasi sebelum menerima; selisih ditahan |
| Sulit menelusuri kejadian | Audit log yang tidak bisa diedit dari aplikasi |

## Alur

```mermaid
flowchart TD
    A[Kurir datang] --> B[Inbound: scan AWB dan RMA]
    B --> C[QC: grade, kategori, action]
    C -->|ship-out| D[Packer]
    C -->|disimpan| E[Stock Control: validasi qty dan berat]
    E -->|cocok| F[Storage bin]
    E -->|selisih| G[Discrepancy]
    G --> E
    F -->|tiket Reverse Logistic| D
    D --> H[Outbound]
    H -->|ada instruksi| I[Kurir]
    H -->|tanpa instruksi| J[HOLD]
    J --> H
    D -->|barang tidak sesuai| K[Investigasi]
```

Tipe kepemilikan:

| Tipe | Kepemilikan | Rekomendasi umum |
|---|---|---|
| **TD (1P)** | Stok milik gudang | Restock, clearance, atau scrap sesuai grade |
| **CC (3P)** | Barang seller marketplace | Kembali ke merchant atau customer |
| **TC (FBB)** | Konsinyasi seller | Restock ke bin merchant atau karantina |

![Meja serah terima inbound](docs/screenshots/inbound.png)

## Keputusan teknis

- **Strategy Pattern untuk disposisi.** Aturan tiap tipe kepemilikan berdiri sendiri. Hasilnya rekomendasi; keputusan tetap di petugas.
- **State machine untuk status RMA.** Lompatan status ditolak di service layer.
- **Satu aturan `SETTLED`** ([order-settlement.ts](src/lib/order-settlement.ts)). Jalur Stock Control, kurir, dan tiket RL memakai fungsi yang sama, sehingga RMA tidak ditutup selagi masih ada barang di gudang.
- **Advisory lock untuk penomoran** ([sequence-lock.ts](src/lib/sequence-lock.ts)). Nomor manifest dari `count() + 1` bentrok saat request bersamaan; transaksi kini antre per prefix, tanpa migrasi.
- **Transaksi database** untuk setiap operasi yang menyentuh banyak tabel.
- **Validasi Zod** di batas API dan service.

Riwayat lengkap ada di [PROJECT_HISTORY.md](PROJECT_HISTORY.md).

## Batasan yang diketahui

- Pemeriksaan peran baru ada di sebagian route API. Route operasional lain hanya memeriksa login, supaya satu akun bisa mencoba seluruh alur selama pengembangan. **Belum layak untuk production.**
- Seed belum membuat bin per kategori QC (Keep WH, Keep Log, dan lainnya); Super Admin membuatnya di `/storage-config`.
- Validasi qty Stock Control menghitung baris barang, bukan jumlah unit.
- RMA yang sudah `SETTLED` tidak dibuka kembali ketika barangnya balik dari Service Center atau merchant.
- Unit test berfokus pada domain logic; belum ada integration test dengan database atau test UI.

## Tech stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, PostgreSQL, Prisma 6, NextAuth v5, Zod, Vitest. CI menjalankan migrasi, lint, test, build, dan type check.

## Menjalankan di lokal

Butuh Node.js 20 dan PostgreSQL.

```bash
git clone https://github.com/fahmiprayuda/wrms.git
cd wrms
npm install
```

Buat file `.env`:

```env
DATABASE_URL="postgresql://user:password@localhost:5432/wrms"
AUTH_SECRET="string-random-minimal-32-karakter"
```

Siapkan database, lalu jalankan:

```bash
npx prisma migrate dev
npm run db:seed                       # akun, bin, contoh RMA
npm run db:seed-master                # data referensi RMA dan SKU
npx tsx prisma/seed-qc-options.ts     # kategori dan action QC
npm run dev                           # http://localhost:3000
```

Akun contoh (password `Password123!`, hanya untuk lokal):

| Peran | Email |
|---|---|
| Super Admin | `admin@wrms.id` |
| Warehouse Lead | `lead@wrms.id` |
| QC Inspector | `qc@wrms.id` |
| Operator | `operator@wrms.id` |
| Reverse Logistic | `rl@wrms.id` |

Perintah lain: `npm run test`, `npm run lint`, `npm run build`, `npm run db:studio`.

## Pembuat

**Fahmi Prayuda**, dengan bantuan *AI-assisted development* untuk desain arsitektur dan implementasi.
