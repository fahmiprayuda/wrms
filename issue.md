# 🎯 ISSUE: Standardisasi UI Full English & Penyempurnaan Auto-Save Draft QC → SC Handover

**Tanggal:** 3 Desember 2026  
**Label:** `enhancement`, `ui-ux`, `qc-inspection`, `stock-control`  
**Prioritas:** Medium

---

## 📋 Ringkasan Perubahan

### 1. Standardisasi UI Full English (Alur Utama QC → Storage)
Menyeragamkan label, tab, header tabel, tombol, placeholder, modal, dan format tanggal (`en-GB`: `02 December 2026, 09:00`) ke bahasa Inggris yang konsisten:
- **Sidebar** ([`src/components/layout/sidebar.tsx`](src/components/layout/sidebar.tsx)): `Manifest History`, `QC & Inspection`, `QC Result`, `QC → SC Handover`, `Stock Control & Storage`, `QC Configuration`.
- **QC Inspection & Manifest Receipt** ([`src/components/inspection/inspection-client-view.tsx`](src/components/inspection/inspection-client-view.tsx), [`src/components/inspection/qc-manifest-receipt-panel.tsx`](src/components/inspection/qc-manifest-receipt-panel.tsx)): Tab (`Manifest Receipt (Cross-Check)`, `Pending QC Queue`, `QC Completed`, `All`), KPI, kolom tabel, dan status validasi QC.
- **QC Result Archive** ([`src/components/inspection/qc-results-client-view.tsx`](src/components/inspection/qc-results-client-view.tsx)): Header, filter, tabel, dan modal detail read-only hasil QC.
- **QC → Stock Control Handover** ([`src/components/warehouse-handover/qc-handover-client-view.tsx`](src/components/warehouse-handover/qc-handover-client-view.tsx)): Tab (`QC Completed (Ready for SC)`, `Weighing & Handover Desk`, `QC → SC Manifest History`), form timbang, dan tabel sesi serah terima.
- **Stock Control & Storage** ([`src/components/disposition/disposition-client-view.tsx`](src/components/disposition/disposition-client-view.tsx)): Banner `Incoming QC Handover Manifests` dan header tabel putaway.
- **RMA Detail** ([`src/components/rma/rma-detail-client-view.tsx`](src/components/rma/rma-detail-client-view.tsx)): `RMA Summary`, `Item Movement Timeline`, dan modal read-only hasil QC.

### 2. Penyempurnaan Auto-Save Draft di `/qc-handover`
- [`src/components/warehouse-handover/qc-handover-client-view.tsx`](src/components/warehouse-handover/qc-handover-client-view.tsx): memperluas penyimpanan draft `localStorage` (`wrms_qc_handover_draft_v1`) agar tidak hanya menyimpan `sessionItems`, `selectedScId`, dan `manifestNotes`, tetapi juga `scanCode`, `matchedEntry`, dan `weightInput` yang sedang diinput di panel *Scan & Input Product Weight (kg)* sehingga tidak hilang saat halaman di-refresh.

---

## ✅ Checklist Verifikasi
- [x] `npx tsc --noEmit` lulus tanpa error (`exit code 0`).
- [x] `npx vitest run` lulus semua (**11 test files, 154 tests passed**).
