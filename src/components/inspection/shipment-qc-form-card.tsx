'use client';

import type { InspectionSubmissionResult } from '@/services/inspection-service';
import { errorMessage } from '@/lib/error-message';
import { resolveShipOutDispositionFromQcAction } from '@/constants/rma';
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Printer,
  Camera,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import { koliLabel } from '@/constants/koli';
import { Button } from '@/components/ui/button';
import {
  InspectionGrade,
  TradeType,
  RmaStatus,
  ItemOwnership,
} from '@/types/domain';
import { generateBarcodeSvgString } from '@/lib/barcode';

export interface QcOptionItem {
  id: string;
  optionType: 'CATEGORY' | 'ACTION';
  code: string;
  label: string;
  description: string | null;
  defaultBinType: string | null;
  isActive: boolean;
  sortOrder: number;
}

export interface InspectionRecordItem {
  id: string;
  shipmentId?: string | null;
  grade: InspectionGrade;
  qcCategoryCode?: string | null;
  qcCategoryLabel?: string | null;
  qcActionCode?: string | null;
  qcActionLabel?: string | null;
  physicalCondition: string;
  sealIntact: boolean;
  matchesDescription: boolean;
  photoUrls?: string[];
  notes: string | null;
  inspectedAt: string | Date;
  inspector?: { name: string; email: string };
}

export interface ReturnItemWithInspection {
  id: string;
  sku: string;
  productName: string;
  quantity: number;
  tradeType: TradeType;
  ownershipType: ItemOwnership;
  merchantName: string | null;
  conditionNotes: string | null;
  currentGrade: InspectionGrade | null;
  currentBinId: string | null;
  inspectionRecords?: InspectionRecordItem[];
}

export interface ShipmentWithInspection {
  id: string;
  shipmentSeq: number;
  shipmentType: string;
  trackingNumber: string;
  courierName: string;
  koliCount: number;
  boxId?: string | null;
  boxIndex?: number | null;
  boxRmaCount?: number | null;
  handoverAt: string | Date;
  qcHandoverAt?: string | Date | null;
  qcHandoverManifest?: {
    completedAt?: string | Date | null;
    manifestNumber: string;
    handedOverBy?: { name: string } | null;
  } | null;
  qcReceivedAt?: string | Date | null;
  qcReceivedBy?: {
    name: string;
    email?: string;
  } | null;
  inspectionRecords?: InspectionRecordItem[];
}

export interface ReturnOrderWithItems {
  id: string;
  rmaNumber: string;
  orderItemId?: string | null;
  trackingNumber: string;
  courierName: string;
  senderName: string;
  senderContact: string;
  tradeType: TradeType;
  koliCount: number;
  notes: string | null;
  status: RmaStatus;
  isHandoverComplete: boolean;
  handoverAt: string | Date | null;
  receivedAt: string | Date;
  needsReQc?: boolean;
  reQcReason?: string | null;
  shipments?: ShipmentWithInspection[];
  returnItems: ReturnItemWithInspection[];
  handoverManifest?: {
    id: string;
    manifestNumber: string;
    driverName: string;
  } | null;
  qcHandoverManifest?: {
    manifestNumber: string;
    handedOverBy?: { name: string } | null;
  } | null;
  qcReceivedAt?: string | Date | null;
  qcReceivedBy?: {
    name: string;
    email?: string;
  } | null;
  receivedBy?: { name: string } | null;
}

export function getRecordForShipment(
  item: ReturnItemWithInspection | null,
  shipment?: ShipmentWithInspection | null
) {
  if (!item) return null;
  if (shipment) {
    const direct =
      item.inspectionRecords?.find((r) => r.shipmentId === shipment.id);
    if (direct) return direct;
    if (shipment.shipmentSeq === 1) {
      return item.inspectionRecords?.find((r) => !r.shipmentId) || null;
    }
    return null;
  }
  return item.inspectionRecords?.[0] || null;
}

function inferGradeFromSelection(categoryCode: string, actionCode: string): InspectionGrade {
  if (actionCode === 'DESTROY_SCRAP') return InspectionGrade.GRADE_D;
  if (
    categoryCode === 'KEEP_LOG' ||
    categoryCode === 'NOT_MATCH' ||
    actionCode === 'SEND_TO_SC' ||
    actionCode === 'CLAIM_LOGISTICS'
  ) {
    return InspectionGrade.GRADE_C;
  }
  if (
    categoryCode === 'KEEP_PO' ||
    actionCode === 'RETURN_TO_MP' ||
    actionCode === 'RETURN_TO_CUSTOMER'
  ) {
    return InspectionGrade.GRADE_B;
  }
  return InspectionGrade.GRADE_A;
}

interface ShipmentQcFormCardProps {
  order: ReturnOrderWithItems;
  item: ReturnItemWithInspection;
  shipment: ShipmentWithInspection | null;
  qcCategories: QcOptionItem[];
  qcActions: QcOptionItem[];
  forceNewForm?: boolean;
  /** Halaman tujuan setelah hasil disimpan. */
  returnHref: string;
  onSaved: (
    orderId: string,
    itemId: string,
    shipmentId: string | null,
    grade: InspectionGrade,
    physicalCondition: string,
    savedRecord: NonNullable<ReturnOrderWithItems['returnItems'][number]['inspectionRecords']>[number]
  ) => void;
}

export function ShipmentQcFormCard({
  order,
  item,
  shipment,
  qcCategories,
  qcActions,
  forceNewForm = false,
  returnHref,
  onSaved,
}: ShipmentQcFormCardProps) {
  const router = useRouter();
  const existingRec = forceNewForm ? null : getRecordForShipment(item, shipment);

  const [sealIntact, setSealIntact] = useState<boolean>(existingRec?.sealIntact ?? true);
  const [matchesDescription, setMatchesDescription] = useState<boolean>(
    existingRec?.matchesDescription ?? true
  );
  const [physicalCondition, setPhysicalCondition] = useState<string>(
    existingRec?.physicalCondition ??
    (!shipment && item.conditionNotes
      ? item.conditionNotes
      : shipment?.shipmentType === 'SUPPLEMENTARY'
        ? 'Kelengkapan susulan lengkap, kondisi baik.'
        : 'Utuh 100%, segel aman, layak restock.')
  );
  const [selectedCategoryCode, setSelectedCategoryCode] = useState<string>(
    existingRec?.qcCategoryCode || qcCategories[0]?.code || 'KEEP_WH'
  );
  const [selectedActionCode, setSelectedActionCode] = useState<string>(
    existingRec?.qcActionCode || qcActions[0]?.code || 'RETURN_TO_WH'
  );
  const [qcNotes] = useState<string>(existingRec?.notes ?? '');
  const [photoUrls, setPhotoUrls] = useState<string[]>(existingRec?.photoUrls ?? []);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<InspectionSubmissionResult | null>(null);
  const [formError, setFormError] = useState('');

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (photoUrls.length + files.length > 10) {
      setFormError('Maksimal 10 foto per pemeriksaan QC.');
      return;
    }

    setIsUploadingPhoto(true);
    setFormError('');
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/upload', { method: 'POST', body: fd });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || `Gagal mengunggah ${file.name}`);
        }
        uploaded.push(json.url);
      }
      setPhotoUrls((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setFormError(errorMessage(err, 'Gagal mengunggah foto.'));
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = (idx: number) => {
    setPhotoUrls((prev) => prev.filter((_, i) => i !== idx));
  };

  const selectedCategory = qcCategories.find((c) => c.code === selectedCategoryCode);
  const selectedAction = qcActions.find((a) => a.code === selectedActionCode);
  const categoryLabel =
    selectedCategory?.label || existingRec?.qcCategoryLabel || selectedCategoryCode;
  const actionLabel =
    selectedAction?.label || existingRec?.qcActionLabel || selectedActionCode;
  const derivedGrade = inferGradeFromSelection(selectedCategoryCode, selectedActionCode);

  const rmaBarcodeSvg = generateBarcodeSvgString(order.rmaNumber, {
    height: 34,
    barWidth: 1.5,
  });

  const handlePrintQcForm = () => {
    const printBarcodeSvg = generateBarcodeSvgString(order.rmaNumber, {
      height: 48,
      barWidth: 1.8,
    });
    const escapeHtml = (val: unknown) =>
      String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const arrivalLabel = shipment
      ? `Kedatangan #${shipment.shipmentSeq} (${shipment.shipmentType === 'SUPPLEMENTARY'
        ? 'Paket Susulan'
        : shipment.shipmentType === 'RETURN_FROM_SC'
          ? 'Kembali dari SC'
          : 'Kedatangan Utama'
      })`
      : 'Pemeriksaan QC';

    const inspectedAtText = existingRec?.inspectedAt
      ? new Date(existingRec.inspectedAt).toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
      : new Date().toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="utf-8" />
        <title>Form Hasil QC - ${escapeHtml(order.rmaNumber)}</title>
        <style>
          @page { size: A4; margin: 14mm; }
          * { box-sizing: border-box; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
            color: #0f172a; margin: 0; padding: 0; font-size: 12px; line-height: 1.45;
          }
          .header {
            display: flex; justify-content: space-between; align-items: flex-start;
            border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px;
          }
          .title { font-size: 15px; font-weight: 800; text-transform: uppercase; margin: 0; }
          .sub { font-size: 11px; color: #64748b; margin-top: 2px; }
          .barcode-box { text-align: right; }
          .rma-code { font-family: monospace; font-size: 13px; font-weight: 700; color: #0A66C2; margin-top: 2px; }
          .card {
            background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px;
            padding: 12px; margin-bottom: 14px;
            -webkit-print-color-adjust: exact; print-color-adjust: exact;
          }
          .row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 8px; }
          .label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 600; display: block; }
          .val { font-size: 12px; font-weight: 700; color: #0f172a; }
          .grade-pill {
            display: inline-block; padding: 4px 10px; border-radius: 4px;
            background: #0A66C2; color: #fff; font-family: monospace; font-weight: 800; font-size: 13px;
            -webkit-print-color-adjust: exact; print-color-adjust: exact;
          }
          .signatures {
            display: flex; justify-content: flex-end; margin-top: 36px; text-align: center;
          }
          .sig-box { width: 240px; }
          .sig-role { color: #475569; font-weight: 600; margin-bottom: 56px; }
          .sig-line { border-top: 1px solid #334155; padding-top: 6px; font-weight: 700; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1 class="title">Form Pemeriksaan QC Barang Retur</h1>
            <div class="sub">Warehouse Return Center — ${escapeHtml(arrivalLabel)}</div>
            <div class="sub">Tanggal Cetak / Inspeksi: ${escapeHtml(inspectedAtText)}</div>
          </div>
          <div class="barcode-box">
            <div>${printBarcodeSvg}</div>
            <div class="rma-code">${escapeHtml(order.rmaNumber)}</div>
          </div>
        </div>

        <div class="card">
          <div class="row">
            <div>
              <span class="label">Nama Produk</span>
              <span class="val">${escapeHtml(item.productName)}</span>
            </div>
            <div>
              <span class="label">SKU</span>
              <span class="val" style="font-family:monospace;">${escapeHtml(item.sku)}</span>
            </div>
          </div>
          <div class="row">
            <div>
              <span class="label">Qty</span>
              <span class="val" style="font-family:monospace;">${escapeHtml(item.quantity)} pcs</span>
            </div>
            <div>
              <span class="label">No RMA</span>
              <span class="val" style="font-family:monospace;">${escapeHtml(order.rmaNumber)}</span>
            </div>
          </div>
          <div class="row">
            <div>
              <span class="label">No Order Id-item</span>
              <span class="val" style="font-family:monospace;">${escapeHtml(order.orderItemId || '—')}</span>
            </div>
            <div>
              <span class="label">Alasan Return</span>
              <span class="val" style="font-weight:500;">${escapeHtml(order.notes || '—')}</span>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="row">
            <div>
              <span class="label">Kemasan / Segel Utuh</span>
              <span class="val">${sealIntact ? 'Ya — Utuh / Aman' : 'Tidak — Terbuka / Rusak'}</span>
            </div>
            <div>
              <span class="label">Sesuai Klaim Retur</span>
              <span class="val">${matchesDescription ? 'Ya — Sesuai Klaim' : 'Tidak Sesuai Klaim'}</span>
            </div>
          </div>
          <div style="margin-bottom:10px;display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div>
              <span class="label">Kategori Hasil QC</span>
              <div style="margin-top:4px;"><span class="grade-pill">${escapeHtml(categoryLabel)}</span></div>
            </div>
            <div>
              <span class="label">Action Tindak Lanjut</span>
              <div style="margin-top:4px;"><span class="grade-pill" style="background:#059669;">${escapeHtml(actionLabel)}</span></div>
            </div>
          </div>
          <div>
            <span class="label">Deskripsi Hasil Pengecekan Fisik</span>
            <div style="background:#fff;border:1px solid #cbd5e1;padding:8px;border-radius:4px;margin-top:4px;">
              ${escapeHtml(physicalCondition)}
            </div>
          </div>
          ${qcNotes.trim()
        ? `<div style="margin-top:8px;"><span class="label">Catatan Tambahan</span><div>${escapeHtml(qcNotes)}</div></div>`
        : ''
      }
        </div>

        <div class="signatures">
          <div class="sig-box">
            <div class="sig-role">Petugas QC Pemeriksa</div>
            <div class="sig-line">( ${escapeHtml(existingRec?.inspector?.name || 'Petugas QC')} )</div>
          </div>
        </div>
      </body>
      </html>
    `;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(htmlContent);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          document.body.removeChild(iframe);
        }, 1000);
      }, 150);
    } else {
      window.print();
    }
  };

  const handleSubmit = async () => {
    if (photoUrls.length === 0) {
      setFormError('Foto hasil QC wajib dilampirkan (minimal 1 foto).');
      return;
    }

    setIsSubmitting(true);
    setFormError('');
    setSubmitSuccess(null);

    try {
      const payload = {
        returnItemId: item.id,
        shipmentId: shipment?.id || undefined,
        grade: derivedGrade,
        qcCategoryCode: selectedCategoryCode,
        qcCategoryLabel: categoryLabel,
        qcActionCode: selectedActionCode,
        qcActionLabel: actionLabel,
        physicalCondition: physicalCondition.trim(),
        sealIntact,
        matchesDescription,
        photoUrls,
        notes: qcNotes.trim() || undefined,
      };

      const res = await fetch('/api/inspection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menyimpan hasil inspeksi');
      }

      setSubmitSuccess(json.data);
      const savedRecord = {
        ...json.data.inspectionRecord,
        shipmentId: shipment?.id || null,
      };
      onSaved(
        order.id,
        item.id,
        shipment?.id || null,
        derivedGrade,
        physicalCondition,
        savedRecord
      );

      router.push(returnHref);
      router.refresh();
    } catch (err) {
      setFormError(errorMessage(err, 'Terjadi kesalahan sistem.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-5">
      {/* Header Form Per Kedatangan */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldCheck className="w-4 h-4 text-[#0A66C2]" />
            <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              {shipment
                ? `Form QC #${shipment.shipmentSeq} — ${shipment.shipmentType === 'SUPPLEMENTARY'
                  ? 'Paket Susulan'
                  : shipment.shipmentType === 'RETURN_FROM_SC'
                    ? 'Kembali dari SC'
                    : 'Kedatangan Utama'
                }`
                : 'Form Pemeriksaan QC & Penetapan Grade'}
            </span>
            {existingRec ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                ✓ {existingRec.qcCategoryLabel || existingRec.grade.replace('_', ' ')}
                {existingRec.qcActionLabel ? ` → ${existingRec.qcActionLabel}` : ''}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                Belum di-QC
              </span>
            )}
          </div>
          {shipment && (
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
              Resi: {shipment.trackingNumber} ({shipment.courierName}) • {koliLabel(shipment)} • Tiba:{' '}
              {new Date(shipment.handoverAt).toLocaleString('id-ID', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 self-end sm:self-center">
          <div className="px-2 py-1 rounded bg-white border border-slate-200 flex flex-col items-center">
            <div dangerouslySetInnerHTML={{ __html: rmaBarcodeSvg }} />
            <span className="font-mono text-[10px] font-bold text-slate-700 leading-none mt-0.5">
              {order.rmaNumber}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handlePrintQcForm}
            className="gap-1.5 text-xs bg-white"
          >
            <Printer className="w-3.5 h-3.5 text-[#0A66C2]" />
            <span>Print Form</span>
          </Button>
        </div>
      </div>

      {/* 1. Pemeriksaan Awal */}
      <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
        <div className="text-xs font-bold text-slate-900 uppercase tracking-wide border-b border-slate-100 pb-2">
          1. Pemeriksaan Awal (Kemasan &amp; Kesesuaian Klaim)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label
            className={clsx(
              'flex items-start gap-2.5 p-3 rounded border text-xs cursor-pointer transition-all',
              sealIntact
                ? 'bg-blue-50/50 border-blue-300 text-blue-900'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            )}
          >
            <input
              type="checkbox"
              checked={sealIntact}
              onChange={(e) => setSealIntact(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-[#0A66C2] focus:ring-[#0A66C2]"
            />
            <div>
              <span className="font-semibold block">Kemasan / Segel Utuh</span>
              <span className="text-[11px] text-slate-500 block">
                Kemasan primer, segel pabrik, atau segel keamanan masih utuh &amp; terjaga
              </span>
            </div>
          </label>

          <label
            className={clsx(
              'flex items-start gap-2.5 p-3 rounded border text-xs cursor-pointer transition-all',
              matchesDescription
                ? 'bg-blue-50/50 border-blue-300 text-blue-900'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            )}
          >
            <input
              type="checkbox"
              checked={matchesDescription}
              onChange={(e) => setMatchesDescription(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-[#0A66C2] focus:ring-[#0A66C2]"
            />
            <div>
              <span className="font-semibold block">Sesuai Klaim Retur</span>
              <span className="text-[11px] text-slate-500 block">
                Kondisi barang cocok dengan alasan retur customer
              </span>
            </div>
          </label>
        </div>
      </div>

      {/* 2. Kategori Hasil QC (Dinamis dari Super Admin) */}
      <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <label className="text-xs font-bold text-slate-900 uppercase tracking-wide">
            2. Kategori Hasil QC (Kelompok Storage)
          </label>
          <span className="text-[10px] text-slate-400">Dapat ditambah Super Admin</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {qcCategories.map((cat) => {
            const isSelected = selectedCategoryCode === cat.code;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryCode(cat.code)}
                className={clsx(
                  'p-2.5 rounded-md border text-left transition-all relative flex flex-col justify-between',
                  isSelected
                    ? 'border-[#0A66C2] ring-2 ring-[#0A66C2]/20 bg-blue-50/50'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={clsx(
                        'text-xs font-bold px-1.5 py-0.5 rounded',
                        isSelected ? 'bg-[#0A66C2] text-white' : 'bg-slate-100 text-slate-800'
                      )}
                    >
                      {cat.label}
                    </span>
                    {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#0A66C2] shrink-0" />}
                  </div>
                  {cat.description && (
                    <p className="text-[10px] text-slate-500 leading-tight mt-1.5">
                      {cat.description}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Action Tindak Lanjut Barang (Dinamis dari Super Admin) */}
      <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <label className="text-xs font-bold text-slate-900 uppercase tracking-wide">
            3. Action Tindak Lanjut Barang
          </label>
          <span className="text-[10px] text-slate-400">Dapat ditambah Super Admin</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {qcActions.map((act) => {
            const isSelected = selectedActionCode === act.code;
            return (
              <button
                key={act.id}
                type="button"
                onClick={() => setSelectedActionCode(act.code)}
                className={clsx(
                  'p-2.5 rounded-md border text-left transition-all relative flex flex-col justify-between',
                  isSelected
                    ? 'border-emerald-600 ring-2 ring-emerald-600/20 bg-emerald-50/60'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={clsx(
                        'text-xs font-bold px-1.5 py-0.5 rounded',
                        isSelected
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-800'
                      )}
                    >
                      {act.label}
                    </span>
                    {isSelected && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    )}
                  </div>
                  {act.description && (
                    <p className="text-[10px] text-slate-500 leading-tight mt-1.5">
                      {act.description}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Deskripsi Hasil Pengecekan Fisik */}
      <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
        <label className="text-xs font-bold text-slate-900 uppercase tracking-wide block border-b border-slate-100 pb-2">
          4. Deskripsi Hasil Pengecekan Fisik
        </label>
        <textarea
          value={physicalCondition}
          onChange={(e) => setPhysicalCondition(e.target.value)}
          rows={2}
          placeholder="Contoh: Utuh 100%, segel aman, atau terdapat penyok/kerusakan..."
          className="w-full px-3 py-2 rounded-md border border-slate-300 bg-white text-xs focus:ring-2 focus:ring-[#0A66C2] focus:outline-hidden"
        />
        <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-500">
          <span>Template cepat:</span>
          {[
            'Utuh 100%, segel aman, layak restock',
            'Kemasan luar penyok/sobek, isi masih aman',
            'Kelengkapan susulan lengkap, kondisi baik',
            'Rusak / bocor / fungsi bermasalah',
            'Kadaluarsa (Expired) / tidak layak konsumsi',
            'Salah kirim barang / tidak sesuai pesanan',
          ].map((txt) => (
            <button
              key={txt}
              type="button"
              onClick={() => setPhysicalCondition(txt)}
              className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-700 transition-colors"
            >
              {txt}
            </button>
          ))}
        </div>
      </div>

      {/* 5. Lampiran Foto Hasil QC (Wajib) */}
      <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <label className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
            <Camera className="w-4 h-4 text-[#0A66C2]" />
            <span>
              5. Lampiran Foto Hasil QC <span className="text-rose-500">*</span>
            </span>
          </label>
          <span className="text-[11px] font-mono text-slate-500">{photoUrls.length}/10 Foto</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-dashed border-[#0A66C2] bg-blue-50/50 text-xs font-semibold text-[#0A66C2] cursor-pointer hover:bg-blue-50 transition-colors">
            <Camera className="w-4 h-4" />
            <span>{isUploadingPhoto ? 'Mengunggah foto...' : 'Pilih / Ambil Foto QC'}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={isUploadingPhoto || photoUrls.length >= 10}
              onChange={(e) => {
                handlePhotoUpload(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>
          <span className="text-[11px] text-slate-500">
            Wajib lampirkan minimal 1 foto kondisi barang (JPG, PNG, WebP, maks. 5MB/foto).
          </span>
        </div>

        {photoUrls.length > 0 && (
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 pt-1">
            {photoUrls.map((url, idx) => (
              <div
                key={`${url}-${idx}`}
                className="relative group rounded-md overflow-hidden border border-slate-200 bg-slate-100 aspect-square"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- foto QC lokal */}
                <img src={url} alt={`Foto QC ${idx + 1}`} className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => handleRemovePhoto(idx)}
                  title="Hapus foto"
                  className="absolute top-1 right-1 p-1 rounded-full bg-rose-600 text-white opacity-90 hover:opacity-100 shadow-xs"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {formError && (
        <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{formError}</span>
        </div>
      )}

      {submitSuccess && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold block">
              Hasil QC {shipment ? `#${shipment.shipmentSeq}` : ''} Berhasil Disimpan!
            </span>
            <span className="text-[11px] text-emerald-700">
              Kategori: <strong>{categoryLabel}</strong> • Action: <strong>{actionLabel}</strong>
            </span>
            {submitSuccess?.autoExecutedToPacker && (
              <span className="text-[11px] text-blue-700 block mt-1">
                📦 Keputusan ship-out tersimpan. Barang masuk antrean serah terima QC → Packer; baru dianggap
                diterima Packer setelah serah terima fisik divalidasi di halaman Packer. Tidak lewat Stock Control.
              </span>
            )}
          </div>
        </div>
      )}

      {resolveShipOutDispositionFromQcAction(selectedActionCode) && (
        <div className="p-2.5 rounded bg-blue-50 border border-blue-200 text-[11px] text-blue-800">
          Action ini <strong>ship-out</strong>: setelah disimpan, barang masuk antrean serah terima{' '}
          <strong>QC → Packer</strong> (tidak lewat Stock Control). Fisik harus diserahkan lewat manifest Packer.
        </div>
      )}

      <div className="flex justify-end">
        <Button
          size="sm"
          onClick={handleSubmit}
          disabled={isSubmitting || isUploadingPhoto}
          className="bg-[#0A66C2] hover:bg-[#084e96] text-white flex items-center gap-1.5"
        >
          {isSubmitting ? (
            'Menyimpan...'
          ) : (
            <>
              <CheckCircle2 className="w-4 h-4" />
              {existingRec
                ? `Update Hasil QC${shipment ? ` #${shipment.shipmentSeq}` : ''}`
                : `Simpan Hasil QC${shipment ? ` #${shipment.shipmentSeq}` : ''}`}
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
