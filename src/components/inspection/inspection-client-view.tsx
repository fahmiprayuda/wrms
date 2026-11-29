'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  ScanBarcode,
  Search,
  CheckCircle2,
  AlertTriangle,
  Package,
  Layers,
  ArrowRight,
  ShieldCheck,
  RotateCcw,
  Sparkles,
  Info,
  Clock,
  UserCheck,
  Check,
  Printer,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  TradeTypeBadge,
  StatusBadge,
  GradeBadge,
} from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  InspectionGrade,
  TradeType,
  RmaStatus,
  ItemOwnership,
  GRADE_LABELS,
  TRADE_TYPE_LABELS,
} from '@/types/domain';
import { generateBarcodeSvgString } from '@/lib/barcode';

interface ReturnItemWithInspection {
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
  inspectionRecords?: Array<{
    id: string;
    shipmentId?: string | null;
    grade: InspectionGrade;
    physicalCondition: string;
    sealIntact: boolean;
    matchesDescription: boolean;
    notes: string | null;
    inspectedAt: string | Date;
    inspector?: { name: string; email: string };
  }>;
}

interface ShipmentWithInspection {
  id: string;
  shipmentSeq: number;
  shipmentType: string;
  trackingNumber: string;
  courierName: string;
  koliCount: number;
  handoverAt: string | Date;
  inspectionRecords?: Array<{
    id: string;
    shipmentId?: string | null;
    grade: InspectionGrade;
    physicalCondition: string;
    sealIntact: boolean;
    matchesDescription: boolean;
    notes: string | null;
    inspectedAt: string | Date;
    inspector?: { name: string; email: string };
  }>;
}

interface ReturnOrderWithItems {
  id: string;
  rmaNumber: string;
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
  receivedBy?: { name: string } | null;
}

interface InspectionClientViewProps {
  initialOrders: ReturnOrderWithItems[];
}

function getRecordForShipment(
  item: ReturnItemWithInspection | null,
  shipment?: ShipmentWithInspection | null
) {
  if (!item) return null;
  if (shipment) {
    const direct =
      shipment.inspectionRecords?.[0] ||
      item.inspectionRecords?.find((r) => r.shipmentId === shipment.id);
    if (direct) return direct;
    if (shipment.shipmentSeq === 1) {
      return item.inspectionRecords?.find((r) => !r.shipmentId) || null;
    }
    return null;
  }
  return item.inspectionRecords?.[0] || null;
}

interface ShipmentQcFormCardProps {
  order: ReturnOrderWithItems;
  item: ReturnItemWithInspection;
  shipment: ShipmentWithInspection | null;
  onSaved: (
    orderId: string,
    itemId: string,
    shipmentId: string | null,
    grade: InspectionGrade,
    physicalCondition: string,
    savedRecord: any
  ) => void;
}

function ShipmentQcFormCard({
  order,
  item,
  shipment,
  onSaved,
}: ShipmentQcFormCardProps) {
  const existingRec = getRecordForShipment(item, shipment);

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
  const [selectedGrade, setSelectedGrade] = useState<InspectionGrade>(
    existingRec?.grade ?? (!shipment && item.currentGrade ? item.currentGrade : InspectionGrade.GRADE_A)
  );
  const [qcNotes, setQcNotes] = useState<string>(existingRec?.notes ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<any | null>(null);
  const [formError, setFormError] = useState('');

  const rmaBarcodeSvg = generateBarcodeSvgString(order.rmaNumber, { height: 34, barWidth: 1.5 });

  const handlePrintQcForm = () => {
    const printBarcodeSvg = generateBarcodeSvgString(order.rmaNumber, { height: 48, barWidth: 1.8 });
    const escapeHtml = (val: unknown) =>
      String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const arrivalLabel = shipment
      ? `Kedatangan #${shipment.shipmentSeq} (${
          shipment.shipmentType === 'SUPPLEMENTARY'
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
            display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin-top: 36px; text-align: center;
          }
          .sig-role { color: #475569; font-weight: 600; margin-bottom: 56px; }
          .sig-line { border-top: 1px solid #334155; padding-top: 6px; margin: 0 24px; font-weight: 700; }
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
              <span class="label">Produk yang Diperiksa</span>
              <span class="val">${escapeHtml(item.productName)}</span>
            </div>
            <div>
              <span class="label">SKU &amp; Qty</span>
              <span class="val" style="font-family:monospace;">${escapeHtml(item.sku)} • ${escapeHtml(item.quantity)} pcs</span>
            </div>
          </div>
          <div>
            <span class="label">Alasan Customer Retur</span>
            <span class="val" style="font-weight:500;">${escapeHtml(order.notes || '—')}</span>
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
          <div style="margin-bottom:10px;">
            <span class="label">Penetapan Grade Kualitas</span>
            <div style="margin-top:4px;"><span class="grade-pill">${escapeHtml(selectedGrade.replace('_', ' '))}</span></div>
          </div>
          <div>
            <span class="label">Deskripsi Hasil Pengecekan Fisik</span>
            <div style="background:#fff;border:1px solid #cbd5e1;padding:8px;border-radius:4px;margin-top:4px;">
              ${escapeHtml(physicalCondition)}
            </div>
          </div>
          ${
            qcNotes.trim()
              ? `<div style="margin-top:8px;"><span class="label">Catatan Tambahan</span><div>${escapeHtml(qcNotes)}</div></div>`
              : ''
          }
        </div>

        <div class="signatures">
          <div>
            <div class="sig-role">Petugas QC Pemeriksa</div>
            <div class="sig-line">( ${escapeHtml(existingRec?.inspector?.name || 'Petugas QC')} )</div>
          </div>
          <div>
            <div class="sig-role">Verifikator / Admin Gudang</div>
            <div class="sig-line">( .............................. )</div>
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
    setIsSubmitting(true);
    setFormError('');
    setSubmitSuccess(null);

    try {
      const payload = {
        returnItemId: item.id,
        shipmentId: shipment?.id || undefined,
        grade: selectedGrade,
        physicalCondition: physicalCondition.trim(),
        sealIntact,
        matchesDescription,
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
      onSaved(order.id, item.id, shipment?.id || null, selectedGrade, physicalCondition, savedRecord);
    } catch (err: any) {
      setFormError(err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/40 space-y-4">
      {/* Header Form Per Kedatangan */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldCheck className="w-4 h-4 text-[#0A66C2]" />
            <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              {shipment
                ? `Form QC #${shipment.shipmentSeq} — ${
                    shipment.shipmentType === 'SUPPLEMENTARY'
                      ? 'Paket Susulan'
                      : shipment.shipmentType === 'RETURN_FROM_SC'
                        ? 'Kembali dari SC'
                        : 'Kedatangan Utama'
                  }`
                : 'Form Pemeriksaan QC & Penetapan Grade'}
            </span>
            {existingRec ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                ✓ Sudah di-QC ({existingRec.grade.replace('_', ' ')})
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                Belum di-QC
              </span>
            )}
          </div>
          {shipment && (
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
              Resi: {shipment.trackingNumber} ({shipment.courierName}) • {shipment.koliCount} Koli • Tiba:{' '}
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

      {/* Checkbox Pemeriksaan Fisik (Umum untuk semua kategori produk) */}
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

      {/* Pilihan Grade Kualitas (Universal) */}
      <div className="space-y-2">
        <label className="text-xs font-semibold text-slate-700 block">
          Penetapan Grade Kualitas (Grading):
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { grade: InspectionGrade.GRADE_A, title: 'GRADE A', subtitle: 'Layak Jual / Mint', desc: 'Utuh, segel aman, layak restock' },
            { grade: InspectionGrade.GRADE_B, title: 'GRADE B', subtitle: 'Minor Flaw', desc: 'Kemasan penyok/lecet ringan, isi aman' },
            { grade: InspectionGrade.GRADE_C, title: 'GRADE C', subtitle: 'Major Defect', desc: 'Cacat fungsi/fisik, perlu service/karantina' },
            { grade: InspectionGrade.GRADE_D, title: 'GRADE D', subtitle: 'Reject / Expired', desc: 'Rusak total, bocor, expired, salah barang' },
          ].map((g) => {
            const isSelected = selectedGrade === g.grade;
            return (
              <button
                key={g.grade}
                type="button"
                onClick={() => setSelectedGrade(g.grade)}
                className={clsx(
                  'p-2.5 rounded-md border text-left transition-all relative flex flex-col justify-between',
                  isSelected
                    ? 'border-[#0A66C2] ring-2 ring-[#0A66C2]/20 bg-blue-50/50'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                )}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span
                      className={clsx(
                        'text-xs font-bold font-mono px-1.5 py-0.5 rounded',
                        isSelected ? 'bg-[#0A66C2] text-white' : 'bg-slate-100 text-slate-700'
                      )}
                    >
                      {g.title}
                    </span>
                    {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#0A66C2]" />}
                  </div>
                  <span className="text-xs font-semibold text-slate-900 block mt-1.5">
                    {g.subtitle}
                  </span>
                  <p className="text-[10px] text-slate-500 leading-tight mt-0.5">{g.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Input Deskripsi Kondisi Fisik */}
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-700 block">
          Deskripsi Hasil Pengecekan Fisik:
        </label>
        <textarea
          value={physicalCondition}
          onChange={(e) => setPhysicalCondition(e.target.value)}
          rows={2}
          placeholder="Contoh: Bodi mulus 100%, plastik pelindung masih utuh..."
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
              className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 transition-colors"
            >
              {txt}
            </button>
          ))}
        </div>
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
              Grade: <strong>{submitSuccess.inspectionRecord.grade}</strong> • Disposisi:{' '}
              <strong>{submitSuccess.dispositionRecommendation.actionType}</strong>
            </span>
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <Button
          size="sm"
          onClick={handleSubmit}
          disabled={isSubmitting}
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

export function InspectionClientView({ initialOrders }: InspectionClientViewProps) {
  const [orders, setOrders] = useState<ReturnOrderWithItems[]>(initialOrders);
  const [searchQuery, setSearchQuery] = useState('');
  const [tradeTypeFilter, setTradeTypeFilter] = useState<'ALL' | TradeType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'GRADED'>('ALL');

  // Scanner state
  const [scannedRma, setScannedRma] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<ReturnOrderWithItems | null>(null);
  const [selectedItem, setSelectedItem] = useState<ReturnItemWithInspection | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const scannerInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    scannerInputRef.current?.focus();
  }, []);

  const handleSelectOrder = (order: ReturnOrderWithItems) => {
    setSelectedOrder(order);
    setSelectedItem(order.returnItems?.[0] || null);
    setErrorMessage('');
  };

  const handleScanSubmit = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const code = scannedRma.trim().toUpperCase();
      if (!code) return;

      const found = orders.find(
        (o) =>
          o.rmaNumber.toUpperCase() === code ||
          o.trackingNumber.toUpperCase() === code
      );

      if (found) {
        handleSelectOrder(found);
        setScannedRma('');
      } else {
        setErrorMessage(`Paket dengan kode "${code}" tidak ditemukan dalam sistem master.`);
      }
    }
  };

  const handleFormSaved = (
    orderId: string,
    itemId: string,
    shipmentId: string | null,
    grade: InspectionGrade,
    physicalCondition: string,
    savedRecord: any
  ) => {
    const updateOrder = (ord: ReturnOrderWithItems): ReturnOrderWithItems => {
      if (ord.id !== orderId) return ord;
      return {
        ...ord,
        status: RmaStatus.GRADED,
        needsReQc: false,
        reQcReason: null,
        shipments: ord.shipments?.map((sh) =>
          sh.id === shipmentId
            ? { ...sh, inspectionRecords: [savedRecord, ...(sh.inspectionRecords || [])] }
            : sh
        ),
        returnItems: ord.returnItems.map((it) =>
          it.id === itemId
            ? {
                ...it,
                currentGrade: grade,
                conditionNotes: physicalCondition,
                inspectionRecords: [savedRecord, ...(it.inspectionRecords || [])],
              }
            : it
        ),
      };
    };

    setOrders((prev) => prev.map(updateOrder));
    setSelectedOrder((prev) => (prev ? updateOrder(prev) : null));
    setSelectedItem((prev) =>
      prev && prev.id === itemId
        ? {
            ...prev,
            currentGrade: grade,
            conditionNotes: physicalCondition,
            inspectionRecords: [savedRecord, ...(prev.inspectionRecords || [])],
          }
        : prev
    );
  };

  // Filtering antrean
  const filteredOrders = orders.filter((order) => {
    if (tradeTypeFilter !== 'ALL' && order.tradeType !== tradeTypeFilter) {
      return false;
    }

    const isGraded = order.returnItems.some((it) => !!it.currentGrade);
    if (statusFilter === 'PENDING' && isGraded) return false;
    if (statusFilter === 'GRADED' && !isGraded) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchRma = order.rmaNumber.toLowerCase().includes(q);
      const matchAwb = order.trackingNumber.toLowerCase().includes(q);
      const matchItem = order.returnItems.some(
        (it) => it.productName.toLowerCase().includes(q) || it.sku.toLowerCase().includes(q)
      );
      return matchRma || matchAwb || matchItem;
    }

    return true;
  });

  // Quick stats
  const totalInQueue = orders.length;
  const pendingCount = orders.filter((o) => !o.returnItems.some((it) => !!it.currentGrade)).length;
  const gradedCount = totalInQueue - pendingCount;

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              QC Inspection & Grading Meja Retur
            </h1>
            <span className="text-xs px-2 py-0.5 rounded font-mono bg-blue-50 text-[#0A66C2] font-semibold border border-blue-200">
              Station BAY-QC-01
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Pemeriksaan fisik barang retur, penetapan grade kualitas (A/B/C/D), dan routing disposisi otomatis.
          </p>
        </div>

        {/* Quick KPI stats */}
        <div className="flex items-center gap-3">
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              Antrean Menunggu
            </span>
            <span className="text-base font-bold text-amber-600 font-mono">
              {pendingCount} <span className="text-xs text-slate-400 font-normal">paket</span>
            </span>
          </div>
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              Sudah Di-Grade
            </span>
            <span className="text-base font-bold text-emerald-600 font-mono">
              {gradedCount} <span className="text-xs text-slate-400 font-normal">paket</span>
            </span>
          </div>
        </div>
      </div>

      {/* FAST SCANNER BARCODE CELL UNTUK QC */}
      <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ScanBarcode className="w-4 h-4 text-[#0A66C2]" />
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Tembak Barcode Paket di Meja QC
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span>Contoh Paket:</span>
            {orders.slice(0, 3).map((o) => (
              <button
                key={o.id}
                onClick={() => handleSelectOrder(o)}
                className="text-[11px] font-mono px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-[#0A66C2] border border-blue-200 transition-colors"
              >
                {o.rmaNumber} ({o.tradeType})
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <input
            ref={scannerInputRef}
            type="text"
            value={scannedRma}
            onChange={(e) => setScannedRma(e.target.value)}
            onKeyDown={handleScanSubmit}
            placeholder="Scan barcode Kode RMA (misal: RMA100101) atau No. Resi lalu tekan Enter..."
            className="w-full px-3.5 py-2.5 rounded-md border border-slate-300 font-mono text-sm bg-slate-50/50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2] focus:border-transparent transition-all placeholder:text-slate-400"
          />
          <div className="absolute right-3 top-2.5 pointer-events-none text-slate-400 text-xs flex items-center gap-1">
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 font-semibold">
              Enter ↵
            </span>
          </div>
        </div>

        {errorMessage && (
          <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>

      {/* ACTIVE WORKBENCH AREA (Tanpa sidebar kiri, judul produk di atas + form full width) */}
      {selectedOrder && selectedItem && (
        <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-5">
          {/* Judul Barang yang Di-QC */}
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Link
                    href={`/rma/${encodeURIComponent(selectedOrder.rmaNumber)}`}
                    className="font-mono font-bold text-base text-[#0A66C2] hover:underline"
                  >
                    {selectedOrder.rmaNumber}
                  </Link>
                  <TradeTypeBadge type={selectedOrder.tradeType} merchantName={selectedItem.merchantName} />
                  <StatusBadge status={selectedOrder.status} />
                  {selectedOrder.needsReQc && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                      <RotateCcw className="w-3 h-3" />
                      Perlu QC Ulang
                    </span>
                  )}
                </div>
                <h2 className="text-base font-bold text-slate-900">{selectedItem.productName}</h2>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-mono">
                  <span>SKU: {selectedItem.sku}</span>
                  <span>•</span>
                  <span>Qty: {selectedItem.quantity} pcs</span>
                </div>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedOrder(null);
                  setSelectedItem(null);
                }}
                className="self-start shrink-0"
              >
                Tutup Form
              </Button>
            </div>

            {selectedOrder.notes && (
              <div className="p-2.5 rounded bg-white border border-slate-200 text-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                  Alasan Customer Retur:
                </span>
                <p className="text-slate-700 italic mt-0.5">&ldquo;{selectedOrder.notes}&rdquo;</p>
              </div>
            )}

            {selectedOrder.needsReQc && (
              <div className="p-2.5 rounded bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-center gap-2">
                <RotateCcw className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>
                  <strong>Perlu QC Ulang:</strong>{' '}
                  {selectedOrder.reQcReason || 'Terdapat kedatangan fisik susulan untuk RMA ini.'}
                </span>
              </div>
            )}
          </div>

          {/* Form QC Terpisah Per Kedatangan Fisik */}
          <div className="space-y-4">
            {selectedOrder.shipments && selectedOrder.shipments.length > 0 ? (
              <div className="space-y-4">
                {selectedOrder.shipments.map((sh) => (
                  <ShipmentQcFormCard
                    key={`${selectedOrder.id}-${sh.id}`}
                    order={selectedOrder}
                    item={selectedItem}
                    shipment={sh}
                    onSaved={handleFormSaved}
                  />
                ))}
              </div>
            ) : (
              <ShipmentQcFormCard
                key={`${selectedOrder.id}-legacy`}
                order={selectedOrder}
                item={selectedItem}
                shipment={null}
                onSaved={handleFormSaved}
              />
            )}
          </div>
        </div>
      )}

      {/* ANTREAN MEJA QC (TABLE VIEW) */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
        {/* Table Toolbar */}
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Antrean Barang Retur Meja QC
            </span>
            <span className="text-xs font-mono text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
              {filteredOrders.length} Paket
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter Status */}
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-xs">
              <button
                onClick={() => setStatusFilter('ALL')}
                className={clsx(
                  'px-2.5 py-1 rounded font-medium transition-colors',
                  statusFilter === 'ALL'
                    ? 'bg-[#0A66C2] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Semua
              </button>
              <button
                onClick={() => setStatusFilter('PENDING')}
                className={clsx(
                  'px-2.5 py-1 rounded font-medium transition-colors',
                  statusFilter === 'PENDING'
                    ? 'bg-[#0A66C2] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Belum di-QC
              </button>
              <button
                onClick={() => setStatusFilter('GRADED')}
                className={clsx(
                  'px-2.5 py-1 rounded font-medium transition-colors',
                  statusFilter === 'GRADED'
                    ? 'bg-[#0A66C2] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Sudah di-Grade
              </button>
            </div>

            {/* Filter Trade Type */}
            <select
              value={tradeTypeFilter}
              onChange={(e) => setTradeTypeFilter(e.target.value as any)}
              className="text-xs px-2.5 py-1.5 rounded border border-slate-200 bg-white text-slate-700 focus:outline-hidden"
            >
              <option value="ALL">Semua Tipe Bisnis</option>
              <option value="TD">TD — Trade Discount (1P)</option>
              <option value="TC">TC — Trade Consignment (FBB)</option>
              <option value="CC">CC — Commission (3P)</option>
            </select>

            {/* Search */}
            <div className="relative">
              <input
                type="text"
                placeholder="Cari RMA / Resi / SKU..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="text-xs pl-7 pr-3 py-1.5 rounded border border-slate-200 bg-white focus:outline-hidden focus:ring-1 focus:ring-[#0A66C2] w-48"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4">Kode RMA & Resi</th>
                <th className="py-3 px-4">Barang & SKU</th>
                <th className="py-3 px-4">Tipe Bisnis</th>
                <th className="py-3 px-4">Serah Terima Kurir</th>
                <th className="py-3 px-4">Status RMA</th>
                <th className="py-3 px-4">Grade QC</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Tidak ada paket retur yang cocok dengan filter.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const item = order.returnItems[0];
                  const isSelected = selectedOrder?.id === order.id;

                  return (
                    <tr
                      key={order.id}
                      className={clsx(
                        'hover:bg-slate-50/80 transition-colors',
                        isSelected && 'bg-blue-50/40'
                      )}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={`/rma/${encodeURIComponent(order.rmaNumber)}`}
                            className="font-mono font-bold text-[#0A66C2] hover:underline"
                          >
                            {order.rmaNumber}
                          </Link>
                          {order.needsReQc && (
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                              QC Ulang
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {order.trackingNumber} ({order.courierName})
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-medium text-slate-900 truncate" title={item?.productName}>
                          {item?.productName || '—'}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          {item?.sku} • {item?.quantity || 1} pcs
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <TradeTypeBadge type={order.tradeType} merchantName={item?.merchantName} />
                      </td>
                      <td className="py-3 px-4">
                        {order.isHandoverComplete ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            Diterima Kurir
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-medium">
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            Menunggu Fisik
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge status={order.status} />
                      </td>
                      <td className="py-3 px-4">
                        <GradeBadge grade={item?.currentGrade} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button
                          variant={isSelected ? 'secondary' : 'outline'}
                          size="sm"
                          onClick={() => handleSelectOrder(order)}
                          className={clsx(
                            'text-xs h-7',
                            isSelected
                              ? 'bg-blue-100 text-[#0A66C2] border-blue-300'
                              : 'text-slate-700 hover:text-[#0A66C2]'
                          )}
                        >
                          {isSelected ? 'Sedang Diperiksa' : 'Periksa QC'}
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
