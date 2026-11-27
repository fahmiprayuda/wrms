'use client';

import React, { useState, useRef, useEffect } from 'react';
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
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  TradeTypeBadge,
  StatusBadge,
  GradeBadge,
  DispositionBadge,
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
import { DispositionService } from '@/services/rma-service';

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

export function InspectionClientView({ initialOrders }: InspectionClientViewProps) {
  const [orders, setOrders] = useState<ReturnOrderWithItems[]>(initialOrders);
  const [searchQuery, setSearchQuery] = useState('');
  const [tradeTypeFilter, setTradeTypeFilter] = useState<'ALL' | TradeType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'GRADED'>('ALL');

  // Scanner state
  const [scannedRma, setScannedRma] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<ReturnOrderWithItems | null>(null);
  const [selectedItem, setSelectedItem] = useState<ReturnItemWithInspection | null>(null);

  // Form QC state
  const [sealIntact, setSealIntact] = useState(true);
  const [matchesDescription, setMatchesDescription] = useState(true);
  const [physicalCondition, setPhysicalCondition] = useState('Mulus 100%, segel original utuh, kelengkapan full.');
  const [selectedGrade, setSelectedGrade] = useState<InspectionGrade>(InspectionGrade.GRADE_A);
  const [qcNotes, setQcNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<any | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const scannerInputRef = useRef<HTMLInputElement>(null);

  // Auto-focus scanner input saat halaman dimuat
  useEffect(() => {
    scannerInputRef.current?.focus();
  }, []);

  // Quick select helper
  const handleSelectOrder = (order: ReturnOrderWithItems) => {
    setSelectedOrder(order);
    if (order.returnItems && order.returnItems.length > 0) {
      const item = order.returnItems[0];
      setSelectedItem(item);
      if (item.currentGrade) {
        setSelectedGrade(item.currentGrade);
      } else {
        setSelectedGrade(InspectionGrade.GRADE_A);
      }
      if (item.conditionNotes) {
        setPhysicalCondition(item.conditionNotes);
      } else {
        setPhysicalCondition('Mulus 100%, segel original utuh, kelengkapan full.');
      }
    }
    setSubmitSuccess(null);
    setErrorMessage('');
  };

  // Barcode scanner Enter handler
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

  // Hitung Disposisi Real-Time sesuai Strategy Pattern (ADR-001)
  const currentDisposition = selectedItem
    ? DispositionService.determine(selectedItem.ownershipType, selectedGrade)
    : null;

  // Submit Grading Handler
  const handleSubmitGrading = async () => {
    if (!selectedItem || !selectedOrder) return;
    setIsSubmitting(true);
    setErrorMessage('');
    setSubmitSuccess(null);

    try {
      const payload = {
        returnItemId: selectedItem.id,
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

      // Update local state orders
      setOrders((prev) =>
        prev.map((ord) => {
          if (ord.id === selectedOrder.id) {
            return {
              ...ord,
              status: RmaStatus.GRADED,
              returnItems: ord.returnItems.map((it) =>
                it.id === selectedItem.id
                  ? {
                      ...it,
                      currentGrade: selectedGrade,
                      conditionNotes: physicalCondition,
                    }
                  : it
              ),
            };
          }
          return ord;
        })
      );

      // Update selectedItem local state
      setSelectedItem((prev) =>
        prev
          ? {
              ...prev,
              currentGrade: selectedGrade,
              conditionNotes: physicalCondition,
            }
          : null
      );
    } catch (err: any) {
      setErrorMessage(err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setIsSubmitting(false);
    }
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

      {/* ACTIVE WORKBENCH AREA */}
      {selectedOrder && selectedItem && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-white p-5 rounded-lg border border-slate-200 shadow-xs">
          {/* Kolom Kiri: Data Identifikasi Fisik & Master Order */}
          <div className="lg:col-span-5 space-y-4 border-b lg:border-b-0 lg:border-r border-slate-200 pb-5 lg:pb-0 lg:pr-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Package className="w-4 h-4 text-[#0A66C2]" />
                Detail Paket Diperiksa
              </span>
              <TradeTypeBadge type={selectedOrder.tradeType} merchantName={selectedItem.merchantName} />
            </div>

            {/* Kotak Ringkasan Paket */}
            <div className="p-3.5 rounded bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-slate-200">
                <span className="text-slate-500 font-medium">Kode RMA:</span>
                <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                  {selectedOrder.rmaNumber}
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-200">
                <span className="text-slate-500 font-medium">No. Resi (AWB):</span>
                <span className="font-mono font-semibold text-slate-800">
                  {selectedOrder.trackingNumber}
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-200">
                <span className="text-slate-500 font-medium">Ekspedisi:</span>
                <span className="font-medium text-slate-800">{selectedOrder.courierName}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-200">
                <span className="text-slate-500 font-medium">Status Serah Terima:</span>
                {selectedOrder.isHandoverComplete ? (
                  <span className="text-emerald-700 font-semibold flex items-center gap-1">
                    <Check className="w-3.5 h-3.5 text-emerald-600" /> Sudah Diterima Kurir
                  </span>
                ) : (
                  <span className="text-amber-700 font-semibold flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-amber-600" /> Menunggu Kurir
                  </span>
                )}
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-500 font-medium">Status RMA:</span>
                <StatusBadge status={selectedOrder.status} />
              </div>
            </div>

            {/* Kotak Detail Barang / SKU */}
            <div className="p-3.5 rounded bg-blue-50/50 border border-blue-200/60 space-y-2 text-xs">
              <span className="text-[11px] font-bold text-[#0A66C2] block uppercase tracking-wider">
                Barang yang Diinspeksi
              </span>
              <p className="font-semibold text-slate-900 text-sm">{selectedItem.productName}</p>
              <div className="flex items-center gap-3 pt-1 text-slate-600 font-mono text-[11px]">
                <span>SKU: {selectedItem.sku}</span>
                <span>•</span>
                <span>Qty: {selectedItem.quantity} pcs</span>
              </div>
              {selectedOrder.notes && (
                <div className="pt-2 border-t border-blue-200/50">
                  <span className="text-[10px] text-slate-500 block uppercase tracking-wider">
                    Klaim Retur Customer:
                  </span>
                  <p className="text-slate-700 italic mt-0.5 bg-white p-2 rounded border border-blue-200/60 text-xs">
                    &ldquo;{selectedOrder.notes}&rdquo;
                  </p>
                </div>
              )}
            </div>

            {/* Status Hasil QC Sebelumnya (jika sudah ada) */}
            {selectedItem.currentGrade && (
              <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-800">Status QC Saat Ini:</span>
                  <GradeBadge grade={selectedItem.currentGrade} />
                </div>
                {selectedItem.conditionNotes && (
                  <p className="text-emerald-700 text-[11px]">{selectedItem.conditionNotes}</p>
                )}
              </div>
            )}
          </div>

          {/* Kolom Kanan: Form QC & Grading Workbench */}
          <div className="lg:col-span-7 space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0A66C2]" />
                Form Pemeriksaan QC & Penetapan Grade
              </span>
              <span className="text-[11px] text-slate-500">Isi hasil pemeriksaan fisik barang</span>
            </div>

            {/* Checkbox Pemeriksaan Fisik */}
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
                  <span className="font-semibold block">Segel Pabrik Utuh (Seal Intact)</span>
                  <span className="text-[11px] text-slate-500 block">
                    Kemasan belum pernah dibuka atau segel hologram aman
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
                    Kondisi fisik cocok dengan alasan retur customer
                  </span>
                </div>
              </label>
            </div>

            {/* Pilihan Grade Kualitas (Interactive Cards) */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-700 block">
                Penetapan Grade Kualitas (Grading):
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {[
                  {
                    grade: InspectionGrade.GRADE_A,
                    title: 'GRADE A',
                    subtitle: 'Mulus / Mint',
                    desc: 'Kondisi 100%, siap jual baru',
                    color: 'emerald',
                  },
                  {
                    grade: InspectionGrade.GRADE_B,
                    title: 'GRADE B',
                    subtitle: 'Minor Flaw',
                    desc: 'Dus penyok / baret halus',
                    color: 'blue',
                  },
                  {
                    grade: InspectionGrade.GRADE_C,
                    title: 'GRADE C',
                    subtitle: 'Major Defect',
                    desc: 'Fungsi error / rusak fisik',
                    color: 'amber',
                  },
                  {
                    grade: InspectionGrade.GRADE_D,
                    title: 'GRADE D',
                    subtitle: 'Scrap / Reject',
                    desc: 'Hancur / salah barang total',
                    color: 'rose',
                  },
                ].map((item) => {
                  const isSelected = selectedGrade === item.grade;
                  return (
                    <button
                      key={item.grade}
                      type="button"
                      onClick={() => setSelectedGrade(item.grade)}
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
                              isSelected
                                ? 'bg-[#0A66C2] text-white'
                                : 'bg-slate-100 text-slate-700'
                            )}
                          >
                            {item.title}
                          </span>
                          {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#0A66C2]" />}
                        </div>
                        <span className="text-xs font-semibold text-slate-900 block mt-1.5">
                          {item.subtitle}
                        </span>
                        <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                          {item.desc}
                        </p>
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
                className="w-full px-3 py-2 rounded-md border border-slate-300 text-xs focus:ring-2 focus:ring-[#0A66C2] focus:outline-hidden"
              />
              <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-500">
                <span>Template cepat:</span>
                {[
                  'Mulus 100%, segel aman, kardus utuh',
                  'Kardus penyok, unit normal 100%',
                  'Baret halus pemakaian wajar',
                  'Fungsi mati total / tidak menyala',
                ].map((txt) => (
                  <button
                    key={txt}
                    type="button"
                    onClick={() => setPhysicalCondition(txt)}
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                  >
                    {txt}
                  </button>
                ))}
              </div>
            </div>

            {/* DYNAMIC DISPOSITION RECOMMENDATION BOX (STRATEGY PATTERN) */}
            {currentDisposition && (
              <div className="p-3.5 rounded-md bg-[#F8FAFC] border border-blue-200/80 shadow-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#0A66C2]" />
                    Rekomendasi Disposisi Otomatis (Strategy Pattern)
                  </span>
                  <DispositionBadge action={currentDisposition.actionType} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1">
                  <div className="bg-white p-2 rounded border border-slate-200">
                    <span className="text-[10px] text-slate-500 block uppercase">Alokasi Rak / Bin:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {currentDisposition.targetBinType} AREA
                    </span>
                  </div>
                  <div className="bg-white p-2 rounded border border-slate-200">
                    <span className="text-[10px] text-slate-500 block uppercase">Notifikasi Seller:</span>
                    <span
                      className={clsx(
                        'font-semibold text-xs',
                        currentDisposition.requiresMerchantNotification
                          ? 'text-amber-700'
                          : 'text-slate-600'
                      )}
                    >
                      {currentDisposition.requiresMerchantNotification
                        ? 'Wajib Dikirim ke Seller'
                        : 'Internal Warehouse Saja'}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-600 italic bg-white p-2 rounded border border-slate-200">
                  &ldquo;{currentDisposition.notes}&rdquo;
                </p>
              </div>
            )}

            {/* Feedback sukses jika sudah submit */}
            {submitSuccess && (
              <div className="p-3.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block">Hasil Inspeksi Berhasil Disimpan!</span>
                  <span className="text-[11px] text-emerald-700 block mt-0.5">
                    RMA <strong>{submitSuccess.rmaNumber}</strong> telah di-grade sebagai{' '}
                    <strong>{submitSuccess.inspectionRecord.grade}</strong>. Rekomendasi disposisi:{' '}
                    <strong>{submitSuccess.dispositionRecommendation.actionType}</strong>.
                  </span>
                </div>
              </div>
            )}

            {/* Action Submit */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedOrder(null);
                  setSelectedItem(null);
                  setSubmitSuccess(null);
                }}
              >
                Tutup Form
              </Button>
              <Button
                size="sm"
                onClick={handleSubmitGrading}
                disabled={isSubmitting}
                className="bg-[#0A66C2] hover:bg-[#084e96] text-white flex items-center gap-1.5"
              >
                {isSubmitting ? (
                  'Menyimpan...'
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    Simpan Hasil QC & Terapkan Grade
                  </>
                )}
              </Button>
            </div>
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
                        <div className="font-mono font-bold text-slate-900">{order.rmaNumber}</div>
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
