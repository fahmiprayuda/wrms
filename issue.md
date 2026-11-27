# 🎯 ISSUE: Penyempurnaan Alur Waktu Checkpoint & Manifest QC pada Halaman Inbound

**Tanggal:** 27 November 2026  
**Prioritas:** 🔴 High  
**Label:** `feature`, `inbound`, `kpi-tracking`, `pdf-manifest`  
**Estimasi:** 3–5 hari kerja  

---

## 📋 Ringkasan Eksekutif

Ada **2 pekerjaan utama** yang harus diselesaikan di halaman Inbound:

1. **Perbaikan "Waktu Penerimaan"** — Kolom waktu di tabel Tab "Paket Diterima (Serah ke QC)" dan Tab "QC dan seterusnya" saat ini menampilkan waktu yang salah. Waktu harus merekam **titik checkpoint saat tombol aksi ditekan**, bukan waktu serah terima kurir sebelumnya. Ini penting untuk perhitungan KPI.

2. **Pembuatan Surat Jalan / Manifest PDF untuk Handover QC** — Saat admin menekan "Serahkan ke Tim QC", sistem harus menghasilkan surat jalan / manifest PDF yang serupa dengan manifest serah terima kurir yang sudah ada di `handover-manifest-modal.tsx`.

---

## 🧠 Konsep Bisnis: Paket Sebagai Bola Bowling

```mermaid
flowchart LR
    A["🚛 Kurir Tiba\n(Serah Terima Fisik)"] -->|"handoverAt\n(waktu serah terima kurir)"| B["📦 Paket Diterima\n(Status: RECEIVED)"]
    B -->|"qcHandoverAt\n(waktu serah terima ke QC)"| C["🔬 Di Tangan QC\n(Status: UNDER_INSPECTION)"]
    C -->|"warehouseHandoverAt\n(waktu serah terima ke\nAdmin Gudang)"| D["🏭 Di Tangan Admin Gudang\n(Status: GRADED → dst)"]

    style A fill:#e0f2fe,stroke:#0284c7
    style B fill:#fef3c7,stroke:#d97706
    style C fill:#dbeafe,stroke:#2563eb
    style D fill:#d1fae5,stroke:#059669
```

> **Analogi**: Paket itu seperti **bola bowling** yang dilempar melewati beberapa titik/pin. Setiap titik perpindahan memiliki **2 timestamp** — kapan paket diserahkan oleh pihak sebelumnya dan kapan paket diterima oleh pihak berikutnya. Data ini nantinya dipakai menghitung **KPI** (berapa lama tiap titik memproses paket).

**Setiap Checkpoint punya:**

| Checkpoint | Waktu Penyerahan | Waktu Penerimaan |
|---|---|---|
| Kurir → Admin Inbound | `handoverAt` ✅ sudah ada | `receivedAt` ✅ sudah ada |
| Admin Inbound → QC | ❌ **belum ada** (`qcHandoverAt`) | ❌ **belum ada** (`qcReceivedAt`) |
| QC → Admin Gudang | ❌ **belum ada** (`warehouseHandoverAt`) | ❌ **belum ada** (`warehouseReceivedAt`) |

---

## 📌 TASK 1: Perbaikan Kolom "Waktu Penerimaan" di Tab Paket Diterima & Tab QC

### 1.1 Masalah Saat Ini

Di file [`inbound-client-view.tsx`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/components/inbound/inbound-client-view.tsx#L1095-L1138), Tab "Paket Diterima (Serah ke QC)" memiliki kolom `WAKTU TERIMA` (baris 1099) yang saat ini menampilkan `order.handoverAt` (baris 1123).

**Masalah**: `handoverAt` adalah waktu saat kurir menyerahkan paket ke admin inbound, **bukan** waktu saat admin menekan tombol "Serahkan ke Tim QC". 

### 1.2 Solusi: Tambah Field Baru di Database

#### Step 1: Migrasi Prisma — Tambah Field Timestamp Checkpoint

Buka file [`prisma/schema.prisma`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/prisma/schema.prisma#L124-L155), cari model `ReturnOrder`, dan **tambahkan field-field berikut** setelah `handoverAt`:

```prisma
model ReturnOrder {
  // ... field existing ...
  handoverAt         DateTime?         // ✅ Sudah ada — waktu serah terima dgn kurir

  // ═══ FIELD BARU: Checkpoint Timestamps ═══
  qcHandoverAt       DateTime?         /// Waktu admin menekan tombol "Serahkan ke Tim QC"
  qcHandoverById     String?           /// ID user admin yang menyerahkan ke QC
  qcReceivedAt       DateTime?         /// Waktu tim QC menerima paket (opsional, untuk tahap berikutnya)
  qcReceivedById     String?           /// ID user QC yang menerima paket

  warehouseHandoverAt   DateTime?      /// Waktu QC menyerahkan ke Admin Gudang  
  warehouseHandoverById String?        /// ID user QC yang menyerahkan ke Admin Gudang
  warehouseReceivedAt   DateTime?      /// Waktu Admin Gudang menerima paket
  warehouseReceivedById String?        /// ID user Admin Gudang yang menerima

  // ... field existing lanjutan ...
}
```

> [!IMPORTANT]
> Setelah menambah field, jalankan migrasi:
> ```bash
> npx prisma migrate dev --name add-checkpoint-timestamps
> npx prisma generate
> ```

#### Step 2: Update Service — Catat `qcHandoverAt` Saat Handover ke QC

Buka file [`src/services/inbound-service.ts`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/services/inbound-service.ts#L171-L224), cari method `handoverToQc()`.

**Saat ini** (baris 203-206), update hanya mengubah `status`:
```typescript
const updated = await tx.returnOrder.update({
  where: { id: order.id },
  data: { status: RmaStatus.UNDER_INSPECTION },
});
```

**Ubah menjadi:**
```typescript
const updated = await tx.returnOrder.update({
  where: { id: order.id },
  data: { 
    status: RmaStatus.UNDER_INSPECTION,
    qcHandoverAt: new Date(),       // ⬅️ BARU: Catat waktu handover ke QC
    qcHandoverById: performedById,  // ⬅️ BARU: Catat siapa yang menyerahkan
  },
});
```

Juga update audit log di baris 208-217 untuk menyertakan field baru:
```typescript
await tx.auditLog.create({
  data: {
    entityType: 'ReturnOrder',
    entityId: order.id,
    action: 'HANDOVER_TO_QC',
    previousState: { status: order.status },
    newState: { 
      status: RmaStatus.UNDER_INSPECTION,
      qcHandoverAt: new Date().toISOString(),  // ⬅️ BARU
    },
    performedById,
  },
});
```

#### Step 3: Update API Response — Sertakan `qcHandoverAt` di Response

Buka file [`src/app/api/inbound/handover-qc/route.ts`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/app/api/inbound/handover-qc/route.ts).

**Tidak perlu diubah** di file ini karena sudah me-return `updated` dari service. Tapi pastikan `handoverToQc()` di service me-return field yang dibutuhkan. Tambahkan `select` yang eksplisit jika diperlukan (opsional, karena Prisma sudah return semua scalar field by default).

#### Step 4: Update Frontend — Tampilkan `qcHandoverAt` Bukan `handoverAt`

Buka file [`src/components/inbound/inbound-client-view.tsx`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/components/inbound/inbound-client-view.tsx).

**Langkah 4a: Tambah field baru di interface `ReceivedOrderRecord`** (sekitar baris 55-69):

```typescript
interface ReceivedOrderRecord {
  id: string;
  rmaNumber: string;
  trackingNumber: string;
  courierName: string;
  koliCount: number;
  status: string;
  handoverAt?: string | Date | null;        // Waktu serah terima kurir (existing)
  qcHandoverAt?: string | Date | null;      // ⬅️ BARU: Waktu serah terima ke QC
  warehouseHandoverAt?: string | Date | null; // ⬅️ BARU: Waktu serah terima ke Admin Gudang
  handoverManifest?: {
    id: string;
    manifestNumber: string;
    logisticsPartner: string;
    driverName: string;
  } | null;
}
```

**Langkah 4b: Ubah header kolom tabel** (baris 1099):

**Sebelum:**
```tsx
<th className="py-3 px-4">WAKTU TERIMA</th>
```

**Sesudah:**
```tsx
<th className="py-3 px-4">WAKTU SERAH TERIMA KE QC</th>
```

**Langkah 4c: Ubah data cell** (baris 1122-1128):

**Sebelum:**
```tsx
<td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
  {order.handoverAt
    ? new Date(order.handoverAt).toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '—'}
</td>
```

**Sesudah:**
```tsx
<td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
  {order.qcHandoverAt
    ? new Date(order.qcHandoverAt).toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '—'}
</td>
```

#### Step 5: Update Server Component — Include Field Baru di Query

Buka file [`src/app/(dashboard)/inbound/page.tsx`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/app/(dashboard)/inbound/page.tsx) dan pastikan query Prisma yang mengambil data `receivedOrders` juga meng-include `qcHandoverAt` dan `warehouseHandoverAt`. Karena field ini ada di model `ReturnOrder` (scalar), Prisma otomatis meng-include-nya. **Namun jika ada `select` yang spesifik, tambahkan field-field baru tersebut.**

#### Step 6: Update `handleHandoverQcSuccess` Callback

Di [`inbound-client-view.tsx`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/components/inbound/inbound-client-view.tsx#L197-L205), saat ini callback hanya update `status`:

```typescript
const handleHandoverQcSuccess = (handedOverIds: string[], message: string) => {
  setReceivedOrders((prev) =>
    prev.map((ord) =>
      handedOverIds.includes(ord.id) 
        ? { ...ord, status: 'UNDER_INSPECTION' } 
        : ord
    )
  );
```

**Ubah menjadi** (tambahkan `qcHandoverAt`):
```typescript
const handleHandoverQcSuccess = (handedOverIds: string[], message: string) => {
  setReceivedOrders((prev) =>
    prev.map((ord) =>
      handedOverIds.includes(ord.id) 
        ? { 
            ...ord, 
            status: 'UNDER_INSPECTION', 
            qcHandoverAt: new Date().toISOString(),  // ⬅️ BARU
          } 
        : ord
    )
  );
```

---

## 📌 TASK 2: Pembuatan Surat Jalan / Manifest PDF untuk Handover QC

### 2.1 Deskripsi

Saat admin menekan tombol **"Serahkan ke Tim QC"** dan berhasil, sistem harus otomatis menampilkan modal surat jalan (manifest) berupa PDF printable, **sama persis formatnya** dengan manifest serah terima kurir yang sudah ada di [`handover-manifest-modal.tsx`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/components/inbound/handover-manifest-modal.tsx).

### 2.2 Langkah Implementasi

#### Step 1: Buat Model Database — `QcHandoverManifest`

Tambahkan model baru di [`prisma/schema.prisma`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/prisma/schema.prisma):

```prisma
/// QcHandoverManifest — Surat Jalan Serah Terima dari Admin Inbound ke Tim QC
model QcHandoverManifest {
  id               String   @id @default(cuid())
  manifestNumber   String   @unique   /// Format: "QC-MNF-YYYYMMDD-XXXX"
  totalKoli        Int      @default(0)
  totalPackages    Int      @default(0)
  notes            String?
  handedOverById   String              /// Admin Inbound yang menyerahkan
  receivedByQcName String?             /// Nama petugas QC yang menerima (input manual / opsional)
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  // Relations
  handedOverBy     User          @relation("QcManifestHandedOverByUser", fields: [handedOverById], references: [id], onDelete: Restrict)
  returnOrders     ReturnOrder[]

  @@index([manifestNumber])
  @@index([createdAt])
  @@map("qc_handover_manifests")
}
```

**Jangan lupa update model `ReturnOrder`** — tambahkan relasi:
```prisma
model ReturnOrder {
  // ... existing fields ...
  qcHandoverManifestId  String?
  
  // ... existing relations ...
  qcHandoverManifest    QcHandoverManifest? @relation(fields: [qcHandoverManifestId], references: [id], onDelete: SetNull)
}
```

**Update juga model `User`** — tambahkan relasi:
```prisma
model User {
  // ... existing relations ...
  qcHandoverManifests  QcHandoverManifest[]  @relation("QcManifestHandedOverByUser")
}
```

Lalu jalankan:
```bash
npx prisma migrate dev --name add-qc-handover-manifest
npx prisma generate
```

#### Step 2: Update Service — Generate Manifest Saat Handover QC

Buka file [`src/services/inbound-service.ts`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/services/inbound-service.ts#L171-L224).

**Modifikasi method `handoverToQc()`** agar juga membuat record `QcHandoverManifest`:

```typescript
static async handoverToQc(orderIds: string[], performedById: string, receivedByQcName?: string) {
  if (!orderIds || orderIds.length === 0) {
    throw new Error('Pilih minimal 1 paket RMA untuk diserahkan ke tim QC.');
  }

  return await prisma.$transaction(async (tx) => {
    const orders = await tx.returnOrder.findMany({
      where: { id: { in: orderIds } },
      include: { returnItems: true },
    });

    if (orders.length === 0) {
      throw new Error('Data paket RMA tidak ditemukan.');
    }

    // ═══ BARU: Generate Manifest Number QC ═══
    const today = new Date();
    const dateStr = today.toISOString().slice(0, 10).replace(/-/g, '');
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const countToday = await tx.qcHandoverManifest.count({
      where: { createdAt: { gte: todayStart } },
    });
    const manifestNumber = `QC-MNF-${dateStr}-${String(countToday + 1).padStart(4, '0')}`;

    // ═══ BARU: Hitung total koli ═══
    const totalKoli = orders.reduce((acc, o) => acc + o.koliCount, 0);
    const totalPackages = orders.length;

    // ═══ BARU: Buat QcHandoverManifest record ═══
    const qcManifest = await tx.qcHandoverManifest.create({
      data: {
        manifestNumber,
        totalKoli,
        totalPackages,
        handedOverById: performedById,
        receivedByQcName: receivedByQcName || null,
      },
    });

    // ═══ Update setiap order (existing logic + field baru) ═══
    const updatedOrders = [];
    for (const order of orders) {
      if (!order.isHandoverComplete) {
        throw new Error(
          `Paket ${order.rmaNumber} belum selesai serah terima kurir (belum ada manifest).`
        );
      }

      let currentStatus = order.status as RmaStatus;
      if (currentStatus === RmaStatus.RECEIVED) {
        RmaStateMachine.validateTransition(currentStatus, RmaStatus.UNBOXED);
        currentStatus = RmaStatus.UNBOXED;
      }
      RmaStateMachine.validateTransition(currentStatus, RmaStatus.UNDER_INSPECTION);

      const updated = await tx.returnOrder.update({
        where: { id: order.id },
        data: { 
          status: RmaStatus.UNDER_INSPECTION,
          qcHandoverAt: new Date(),
          qcHandoverById: performedById,
          qcHandoverManifestId: qcManifest.id,  // ⬅️ Link ke manifest QC
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: 'ReturnOrder',
          entityId: order.id,
          action: 'HANDOVER_TO_QC',
          previousState: { status: order.status },
          newState: { 
            status: RmaStatus.UNDER_INSPECTION,
            qcHandoverAt: new Date().toISOString(),
            qcManifestNumber: manifestNumber,
          },
          performedById,
        },
      });

      updatedOrders.push(updated);
    }

    // ═══ BARU: Return manifest lengkap ═══
    const fullManifest = await tx.qcHandoverManifest.findUnique({
      where: { id: qcManifest.id },
      include: {
        returnOrders: true,
        handedOverBy: { select: { name: true, email: true } },
      },
    });

    return { updatedOrders, qcManifest: fullManifest };
  });
}
```

#### Step 3: Update API Route — Return Manifest Data

Buka file [`src/app/api/inbound/handover-qc/route.ts`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/app/api/inbound/handover-qc/route.ts).

**Ubah response** dari:
```typescript
return NextResponse.json({
  message: `${updated.length} paket berhasil di-handover ke tim QC.`,
  data: updated,
});
```

**Menjadi:**
```typescript
const result = await InboundService.handoverToQc(parsed.orderIds, userId);

return NextResponse.json({
  message: `${result.updatedOrders.length} paket berhasil di-handover ke tim QC.`,
  data: result.updatedOrders,
  manifest: result.qcManifest,  // ⬅️ BARU: Sertakan manifest QC
});
```

#### Step 4: Buat Komponen Modal — `HandoverQcManifestModal`

Buat file baru: `src/components/inbound/handover-qc-manifest-modal.tsx`

**Referensi utama:** Copy-paste dan modifikasi dari [`handover-manifest-modal.tsx`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/components/inbound/handover-manifest-modal.tsx).

**Perbedaan utama dengan manifest kurir:**

| Aspek | Manifest Kurir (existing) | Manifest QC (baru) |
|---|---|---|
| Judul | "Bukti Serah Terima Fisik Paket Retur" | "Surat Jalan Serah Terima ke Tim QC" |
| Nomor | `MNF-YYYYMMDD-XXXX` | `QC-MNF-YYYYMMDD-XXXX` |
| Info Grid | Ekspedisi, Kurir, Nopol, Koli | Admin Penyerah, Petugas QC, Koli |
| Tanda Tangan | "Kurir / Ekspedisi" vs "Admin Inbound" | "Admin Inbound" vs "Petugas QC" |
| Kolom Tabel | RMA, AWB, Koli | RMA, AWB, Koli, Ekspedisi Asal |

Berikut outline kode-nya:

```tsx
'use client';

import React from 'react';
import { X, Printer, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface QcManifestModalProps {
  manifest: any | null;
  onClose: () => void;
}

export function HandoverQcManifestModal({ manifest, onClose }: QcManifestModalProps) {
  if (!manifest) return null;

  const formattedDate = new Date(manifest.createdAt).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const adminName = manifest.handedOverBy?.name || 'Admin Inbound';

  const handlePrint = () => {
    // ═══ Gunakan pattern yang SAMA PERSIS dengan handover-manifest-modal.tsx ═══
    // ═══ Referensi: baris 30-220 di handover-manifest-modal.tsx ═══
    // 
    // Yang perlu diubah:
    // 1. Title: "Surat Jalan Serah Terima ke Tim QC"
    // 2. Nomor manifest: manifest.manifestNumber (QC-MNF-xxx)
    // 3. Grid info: ganti Ekspedisi/Kurir/Nopol → Admin Penyerah / Petugas QC
    // 4. Tanda tangan: "Yang Menyerahkan (Admin Inbound)" vs "Yang Menerima (Petugas QC)"
    // 5. Tambah kolom "Ekspedisi Asal" di tabel daftar paket
    
    const htmlContent = `
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="utf-8" />
        <title>Surat Jalan QC - ${manifest.manifestNumber}</title>
        <style>
          /* ═══ COPY style dari handover-manifest-modal.tsx baris 53-120 ═══ */
        </style>
      </head>
      <body>
        <!-- Header (sama, ganti subtitle) -->
        <!-- Grid Info (ganti field: Admin Penyerah, Petugas QC, Total Koli) -->
        <!-- Tabel Paket (tambah kolom Ekspedisi Asal) -->
        <!-- Tanda Tangan (ganti label) -->
      </body>
      </html>
    `;

    // ═══ COPY PERSIS mekanisme iframe print dari baris 195-219 ═══
    const iframe = document.createElement('iframe');
    // ... (sama persis)
  };

  return (
    // ═══ COPY PERSIS layout modal dari handover-manifest-modal.tsx baris 222-388 ═══
    // Ganti konten yang berbeda sesuai tabel perbandingan di atas
    <div>...</div>
  );
}
```

> [!TIP]
> Jangan buat dari nol! **Copy seluruh isi `handover-manifest-modal.tsx`**, rename component dan props, lalu ubah bagian yang berbeda saja. Ini jauh lebih cepat dan konsisten secara visual.

#### Step 5: Integrasikan Modal ke Alur Handover QC

Buka [`src/components/inbound/handover-qc-modal.tsx`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/components/inbound/handover-qc-modal.tsx).

**Modifikasi `handleSubmit()`** (baris 113-143) agar menyertakan data manifest di callback:

```typescript
const handleSubmit = async () => {
  // ... existing validation & fetch ...
  
  const json = await res.json();
  if (!res.ok) {
    setScanError(json.error || 'Gagal handover paket ke tim QC.');
    return;
  }

  onHandoverSuccess(
    orderIds,
    json.message || `${orderIds.length} paket berhasil diserahkan ke tim QC.`,
    json.manifest  // ⬅️ BARU: Tambah parameter manifest
  );
  onClose();
};
```

**Update interface callback:**
```typescript
interface HandoverQcModalProps {
  isOpen: boolean;
  onClose: () => void;
  receivedOrders: QcHandoverCandidate[];
  onHandoverSuccess: (
    handedOverIds: string[], 
    message: string,
    manifest?: any  // ⬅️ BARU
  ) => void;
}
```

#### Step 6: Handle Manifest di Parent Component

Buka [`src/components/inbound/inbound-client-view.tsx`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/components/inbound/inbound-client-view.tsx).

**Langkah 6a: Import komponen baru**
```typescript
import { HandoverQcManifestModal } from './handover-qc-manifest-modal';
```

**Langkah 6b: Tambah state untuk manifest QC** (setelah baris 195):
```typescript
const [generatedQcManifest, setGeneratedQcManifest] = useState<any | null>(null);
```

**Langkah 6c: Update callback** (baris 197-205):
```typescript
const handleHandoverQcSuccess = (
  handedOverIds: string[], 
  message: string,
  manifest?: any  // ⬅️ BARU
) => {
  setReceivedOrders((prev) =>
    prev.map((ord) =>
      handedOverIds.includes(ord.id)
        ? { ...ord, status: 'UNDER_INSPECTION', qcHandoverAt: new Date().toISOString() }
        : ord
    )
  );
  setHandoverQcNotice(message);
  
  // ⬅️ BARU: Tampilkan modal manifest QC
  if (manifest) {
    setGeneratedQcManifest(manifest);
  }
  
  router.refresh();
};
```

**Langkah 6d: Render modal** (tambahkan di akhir sebelum `</div>` penutup, sekitar baris 1155):
```tsx
{/* Modal Surat Jalan QC */}
<HandoverQcManifestModal
  manifest={generatedQcManifest}
  onClose={() => setGeneratedQcManifest(null)}
/>
```

---

## 🧪 Checklist Verifikasi (Definition of Done)

### Task 1 — Waktu Checkpoint

- [ ] Field `qcHandoverAt`, `qcHandoverById` berhasil ditambah di schema Prisma & migrasi sukses
- [ ] Method `handoverToQc()` di `inbound-service.ts` menyimpan `qcHandoverAt = new Date()`
- [ ] Tab "Paket Diterima (Serah ke QC)" menampilkan `qcHandoverAt` (bukan `handoverAt`)
- [ ] Header kolom berubah dari "WAKTU TERIMA" menjadi "WAKTU SERAH TERIMA KE QC"
- [ ] Jika paket belum di-handover ke QC, kolom menampilkan "—"
- [ ] Callback `handleHandoverQcSuccess` turut set `qcHandoverAt` agar UI langsung update tanpa refresh
- [ ] Audit log mencatat `qcHandoverAt` di field `newState`

### Task 2 — Manifest PDF QC

- [ ] Model `QcHandoverManifest` berhasil dibuat di Prisma & migrasi sukses
- [ ] `ReturnOrder` memiliki relasi `qcHandoverManifestId` ke `QcHandoverManifest`
- [ ] API `/api/inbound/handover-qc` me-return field `manifest` di response JSON
- [ ] Komponen `HandoverQcManifestModal` dibuat di `src/components/inbound/`
- [ ] Modal manifest QC muncul otomatis setelah handover QC berhasil
- [ ] Tombol "Cetak / Print" berfungsi dengan format A4 rapi (via iframe print)
- [ ] Judul manifest: "Surat Jalan Serah Terima ke Tim QC"
- [ ] Nomor manifest format: `QC-MNF-YYYYMMDD-XXXX`
- [ ] Area tanda tangan: "Yang Menyerahkan (Admin Inbound)" vs "Yang Menerima (Petugas QC)"
- [ ] Tabel paket menampilkan: No, Kode RMA, No Resi, Koli, dan opsional Ekspedisi Asal

---

## 📂 File yang Perlu Diubah (Ringkasan)

| No | File | Aksi | Keterangan |
|---|---|---|---|
| 1 | `prisma/schema.prisma` | ✏️ Edit | Tambah field checkpoint + model `QcHandoverManifest` |
| 2 | `src/services/inbound-service.ts` | ✏️ Edit | Update `handoverToQc()` — set timestamp + buat manifest |
| 3 | `src/app/api/inbound/handover-qc/route.ts` | ✏️ Edit | Return manifest di response |
| 4 | `src/components/inbound/inbound-client-view.tsx` | ✏️ Edit | Update interface, kolom, callback, render modal baru |
| 5 | `src/components/inbound/handover-qc-modal.tsx` | ✏️ Edit | Tambah parameter manifest di callback |
| 6 | `src/components/inbound/handover-qc-manifest-modal.tsx` | 🆕 Buat | Komponen modal manifest QC (copy & modif dari `handover-manifest-modal.tsx`) |
| 7 | `src/app/(dashboard)/inbound/page.tsx` | ✏️ Edit (cek) | Pastikan query Prisma include field baru |

---

## ⚠️ Hal yang Perlu Diperhatikan

> [!WARNING]
> 1. **Jangan ubah alur state machine** di [`domain.ts`](file:///Users/fahmiprayuda/.gemini/antigravity/scratch/wrms/src/types/domain.ts#L93-L101). Transisi `RECEIVED → UNBOXED → UNDER_INSPECTION` sudah benar. Yang diubah hanya **data tambahan** yang dicatat saat transisi.
> 2. **Jangan ubah format manifest kurir** (`MNF-YYYYMMDD-XXXX`). Format manifest QC harus **berbeda** (`QC-MNF-YYYYMMDD-XXXX`) agar tidak tertukar.
> 3. **Backward compatibility** — Field baru harus `DateTime?` (nullable) agar data lama yang sudah ada tidak error.

> [!NOTE]
> Urutan pengerjaan yang disarankan:
> 1. Schema Prisma + migrasi (Task 1 Step 1 + Task 2 Step 1 — kerjakan sekaligus)
> 2. Update service layer (Task 1 Step 2 + Task 2 Step 2 — kerjakan sekaligus)
> 3. Update API route (Task 2 Step 3)
> 4. Buat komponen modal manifest QC (Task 2 Step 4)
> 5. Update frontend komponen (Task 1 Step 4-6 + Task 2 Step 5-6)
> 6. Testing end-to-end
