'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Split,
  ScanBarcode,
  Search,
  CheckCircle2,
  AlertTriangle,
  Package,
  Boxes,
  Truck,
  Sparkles,
  ArrowRight,
  PackageCheck,
  Scale,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  TradeTypeBadge,
  StatusBadge,
  GradeBadge,
  DispositionBadge,
} from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DispositionType,
  InspectionGrade,
  ItemOwnership,
  RmaStatus,
  TradeType,
} from '@/types/domain';
import { DispositionService } from '@/services/rma-service';

interface BinOption {
  id: string;
  code: string;
  label: string;
  binType: string;
  capacity: number;
  currentOccupancy: number;
}

interface DispositionItem {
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
  currentBin: BinOption | null;
  inspectionRecords: Array<{
    id: string;
    grade: InspectionGrade;
    physicalCondition: string;
    sealIntact: boolean;
    matchesDescription: boolean;
    inspectedAt: string | Date;
    inspector?: { name: string };
  }>;
  dispositionActions: Array<{
    id: string;
    actionType: DispositionType;
    merchantDispatchTrackingNumber: string | null;
    notes: string | null;
    executedAt: string | Date;
    destinationBin: BinOption | null;
    performedBy?: { name: string };
  }>;
}

interface DispositionOrder {
  id: string;
  rmaNumber: string;
  trackingNumber: string;
  courierName: string;
  tradeType: TradeType;
  status: RmaStatus;
  weightKg?: number | null;
  warehouseHandoverManifest?: {
    manifestNumber: string;
    receivedByScName: string;
  } | null;
  returnItems: DispositionItem[];
}

interface DispositionClientViewProps {
  initialOrders: DispositionOrder[];
  bins: BinOption[];
  incomingManifests?: any[];
}

const ACTION_OPTIONS: Array<{ value: DispositionType; label: string; binType: string }> = [
  { value: 'RESTOCK', label: 'Restock ke Rak Utama', binType: 'RESTOCK' },
  { value: 'CLEARANCE_SALE', label: 'Clearance / Bazaar', binType: 'CLEARANCE' },
  { value: 'RETURN_TO_MERCHANT', label: 'Return to Merchant (RTM)', binType: 'OUTBOUND_STAGING' },
  { value: 'RETURN_TO_CUSTOMER', label: 'Kirim Balik ke Customer', binType: 'OUTBOUND_STAGING' },
  { value: 'QUARANTINE', label: 'Karantina / Dispute', binType: 'QUARANTINE' },
  { value: 'SCRAP', label: 'Pemusnahan (Scrap)', binType: 'SCRAP' },
];

export function DispositionClientView({
  initialOrders,
  bins: initialBins,
  incomingManifests = [],
}: DispositionClientViewProps) {
  const router = useRouter();
  const [orders, setOrders] = useState<DispositionOrder[]>(initialOrders);
  const [bins, setBins] = useState<BinOption[]>(initialBins);
  const [confirmingManifestId, setConfirmingManifestId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [tradeTypeFilter, setTradeTypeFilter] = useState<'ALL' | TradeType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'SETTLED'>('PENDING');

  const [scannedCode, setScannedCode] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<DispositionOrder | null>(null);
  const [selectedItem, setSelectedItem] = useState<DispositionItem | null>(null);

  // Form state
  const [actionType, setActionType] = useState<DispositionType>('RESTOCK');
  const [destinationBinId, setDestinationBinId] = useState<string>('');
  const [merchantTracking, setMerchantTracking] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const scannerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    scannerRef.current?.focus();
  }, []);

  const pickBestBin = (targetBinType: string, currentBins: BinOption[]) => {
    const match = currentBins.find((b) => b.binType === targetBinType && b.currentOccupancy < b.capacity);
    return match?.id ?? currentBins[0]?.id ?? '';
  };

  const handleSelectOrder = (order: DispositionOrder) => {
    setSelectedOrder(order);
    setErrorMessage('');
    setSuccessMessage('');

    const item = order.returnItems[0];
    if (item) {
      setSelectedItem(item);
      if (item.currentGrade) {
        const rec = DispositionService.determine(item.ownershipType, item.currentGrade);
        setActionType(rec.actionType);
        setDestinationBinId(pickBestBin(rec.targetBinType, bins));
        setNotes(rec.notes);
      }
      setMerchantTracking('');
    }
  };

  const handleActionTypeChange = (nextAction: DispositionType) => {
    setActionType(nextAction);
    const meta = ACTION_OPTIONS.find((a) => a.value === nextAction);
    if (meta) {
      setDestinationBinId(pickBestBin(meta.binType, bins));
    }
  };

  const handleScanSubmit = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const code = scannedCode.trim().toUpperCase();
      if (!code) return;

      const found = orders.find(
        (o) => o.rmaNumber.toUpperCase() === code || o.trackingNumber.toUpperCase() === code
      );
      if (found) {
        handleSelectOrder(found);
        setScannedCode('');
      } else {
        setErrorMessage(`Kode "${code}" tidak ditemukan di antrean barang yang sudah di-Grade QC.`);
      }
    }
  };

  const handleExecute = async () => {
    if (!selectedOrder || !selectedItem) return;
    setIsSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const res = await fetch('/api/disposition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          returnItemId: selectedItem.id,
          actionType,
          destinationBinId,
          merchantDispatchTrackingNumber:
            actionType === 'RETURN_TO_MERCHANT' || actionType === 'RETURN_TO_CUSTOMER'
              ? merchantTracking.trim() || null
              : null,
          notes: notes.trim(),
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal mengeksekusi disposisi');
      }

      const destBin = bins.find((b) => b.id === destinationBinId) ?? null;

      // Update local bins occupancy
      setBins((prev) =>
        prev.map((b) => {
          if (b.id === selectedItem.currentBinId && b.id !== destinationBinId) {
            return { ...b, currentOccupancy: Math.max(0, b.currentOccupancy - selectedItem.quantity) };
          }
          if (b.id === destinationBinId && b.id !== selectedItem.currentBinId) {
            return { ...b, currentOccupancy: b.currentOccupancy + selectedItem.quantity };
          }
          return b;
        })
      );

      // Update local orders
      setOrders((prev) =>
        prev.map((ord) => {
          if (ord.id !== selectedOrder.id) return ord;
          return {
            ...ord,
            status: RmaStatus.SETTLED,
            returnItems: ord.returnItems.map((it) =>
              it.id === selectedItem.id
                ? {
                  ...it,
                  currentBinId: destinationBinId,
                  currentBin: destBin,
                  dispositionActions: [json.data.dispositionAction],
                }
                : it
            ),
          };
        })
      );

      setSelectedOrder((prev) => (prev ? { ...prev, status: RmaStatus.SETTLED } : null));
      setSelectedItem((prev) =>
        prev
          ? {
            ...prev,
            currentBinId: destinationBinId,
            currentBin: destBin,
            dispositionActions: [json.data.dispositionAction],
          }
          : null
      );

      setSuccessMessage(
        `RMA ${selectedOrder.rmaNumber} selesai diproses (${actionType}) dan dipindahkan ke bin ${json.data.destinationBinCode}.`
      );
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Terjadi kesalahan sistem.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const pendingOrders = orders.filter((o) => o.status !== RmaStatus.SETTLED);
  const settledOrders = orders.filter((o) => o.status === RmaStatus.SETTLED);

  const filteredOrders = orders.filter((order) => {
    if (tradeTypeFilter !== 'ALL' && order.tradeType !== tradeTypeFilter) return false;
    if (statusFilter === 'PENDING' && order.status === RmaStatus.SETTLED) return false;
    if (statusFilter === 'SETTLED' && order.status !== RmaStatus.SETTLED) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        order.rmaNumber.toLowerCase().includes(q) ||
        order.trackingNumber.toLowerCase().includes(q) ||
        order.returnItems.some(
          (it) => it.sku.toLowerCase().includes(q) || it.productName.toLowerCase().includes(q)
        )
      );
    }
    return true;
  });

  const recommendation =
    selectedItem?.currentGrade
      ? DispositionService.determine(selectedItem.ownershipType, selectedItem.currentGrade)
      : null;

  const pendingManifests = incomingManifests.filter((m) => !m.scConfirmedAt);

  const handleConfirmScReceipt = async (manifestId: string) => {
    setConfirmingManifestId(manifestId);
    setErrorMessage('');
    setSuccessMessage('');
    try {
      const res = await fetch('/api/warehouse-handover/receive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manifestId }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal mengonfirmasi penerimaan manifest.');
      }
      setSuccessMessage(json.message || 'Manifest diterima Stock Control.');
      router.refresh();
    } catch (err: any) {
      setErrorMessage(err.message || 'Gagal mengonfirmasi penerimaan manifest.');
    } finally {
      setConfirmingManifestId(null);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Stock Control &amp; Putaway Storage
            </h1>
            <span className="text-xs px-2 py-0.5 rounded font-mono bg-blue-50 text-[#0A66C2] font-semibold border border-blue-200">
              ADR-001 Strategy
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Eksekusi keputusan akhir barang yang telah di-grade QC (Restock, Clearance, RTM, Karantina, atau Scrap) dan alokasi rak gudang.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              Siap Disposisi
            </span>
            <span className="text-base font-bold text-amber-600 font-mono">
              {pendingOrders.length} <span className="text-xs text-slate-400 font-normal">RMA</span>
            </span>
          </div>
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              Selesai (Settled)
            </span>
            <span className="text-base font-bold text-emerald-600 font-mono">
              {settledOrders.length} <span className="text-xs text-slate-400 font-normal">RMA</span>
            </span>
          </div>
        </div>
      </div>

      {/* Manifest Masuk dari QC (Menunggu Konfirmasi Terima Stock Control) */}
      {pendingManifests.length > 0 && (
        <div className="bg-white rounded-lg border border-amber-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900 uppercase tracking-wider">
              <PackageCheck className="w-4 h-4 text-amber-700" />
              <span>Incoming QC Handover Manifests ({pendingManifests.length})</span>
            </div>
            <span className="text-[11px] text-amber-800">
              Confirm item receipt &amp; weight (kg) before assigning storage bin
            </span>
          </div>
          <div className="divide-y divide-amber-100">
            {pendingManifests.map((mnf) => (
              <div
                key={mnf.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#0A66C2]">
                      {mnf.manifestNumber}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                      <Scale className="w-3 h-3" />
                      {mnf.totalPackages} pkgs • {Number(mnf.totalWeightKg || 0).toFixed(2)} kg
                    </span>
                  </div>
                  <div className="text-slate-600">
                    Handed over by QC: <strong>{mnf.handedOverBy?.name}</strong> → SC Receiver:{' '}
                    <strong>{mnf.receivedByScName}</strong>
                  </div>
                </div>
                <Button
                  type="button"
                  disabled={confirmingManifestId === mnf.id}
                  onClick={() => handleConfirmScReceipt(mnf.id)}
                >
                  <PackageCheck className="w-3.5 h-3.5 mr-1.5" />
                  <span>
                    {confirmingManifestId === mnf.id
                      ? 'Confirming...'
                      : 'Confirm Receipt'}
                  </span>
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Scanner Barcode RMA */}
      <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ScanBarcode className="w-4 h-4 text-[#0A66C2]" />
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Tembak Barcode RMA untuk Routing Bin
            </span>
          </div>
          {pendingOrders.length > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <span>Siap Routing:</span>
              {pendingOrders.slice(0, 3).map((o) => (
                <button
                  key={o.id}
                  onClick={() => handleSelectOrder(o)}
                  className="text-[11px] font-mono px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-[#0A66C2] border border-blue-200 transition-colors"
                >
                  {o.rmaNumber} ({o.tradeType})
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="relative">
          <input
            ref={scannerRef}
            type="text"
            value={scannedCode}
            onChange={(e) => setScannedCode(e.target.value)}
            onKeyDown={handleScanSubmit}
            placeholder="Scan barcode Kode RMA yang sudah di-Grade QC lalu tekan Enter..."
            className="w-full px-3.5 py-2.5 rounded-md border border-slate-300 font-mono text-sm bg-slate-50/50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
          />
          <div className="absolute right-3 top-2.5 pointer-events-none text-slate-400 text-xs">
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

      {/* Active Disposition Workbench */}
      {selectedOrder && selectedItem && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-white p-5 rounded-lg border border-slate-200 shadow-xs">
          {/* Left: Info Barang & Hasil QC */}
          <div className="lg:col-span-5 space-y-4 border-b lg:border-b-0 lg:border-r border-slate-200 pb-5 lg:pb-0 lg:pr-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Package className="w-4 h-4 text-[#0A66C2]" />
                Ringkasan Hasil QC
              </span>
              <TradeTypeBadge type={selectedOrder.tradeType} merchantName={selectedItem.merchantName} />
            </div>

            <div className="p-3.5 rounded bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-slate-200">
                <span className="text-slate-500">Kode RMA:</span>
                <span className="font-mono font-bold text-slate-900">{selectedOrder.rmaNumber}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-200">
                <span className="text-slate-500">Status RMA:</span>
                <StatusBadge status={selectedOrder.status} />
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-200">
                <span className="text-slate-500">Grade QC:</span>
                <GradeBadge grade={selectedItem.currentGrade} />
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-500">Bin Saat Ini:</span>
                <span className="font-mono font-semibold text-slate-800">
                  {selectedItem.currentBin ? `${selectedItem.currentBin.code} (${selectedItem.currentBin.label})` : 'Belum ditempatkan'}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded bg-blue-50/50 border border-blue-200/60 space-y-1.5 text-xs">
              <p className="font-semibold text-slate-900 text-sm">{selectedItem.productName}</p>
              <p className="font-mono text-[11px] text-slate-600">
                SKU: {selectedItem.sku} • Qty: {selectedItem.quantity} pcs
              </p>
              {selectedItem.conditionNotes && (
                <p className="text-slate-700 italic bg-white p-2 rounded border border-blue-200/50 mt-2">
                  Kondisi QC: &ldquo;{selectedItem.conditionNotes}&rdquo;
                </p>
              )}
            </div>
          </div>

          {/* Right: Execution Form */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Split className="w-4 h-4 text-[#0A66C2]" />
                Eksekusi Disposisi & Routing Bin
              </span>
            </div>

            {recommendation && (
              <div className="p-3 rounded-md bg-blue-50/60 border border-blue-200 text-xs flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <span className="font-bold text-[#0A66C2] flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" /> Rekomendasi Sistem:
                  </span>
                  <p className="text-slate-700">{recommendation.notes}</p>
                </div>
                <DispositionBadge action={recommendation.actionType} />
              </div>
            )}

            {selectedOrder.status === RmaStatus.SETTLED ? (
              <div className="p-4 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 space-y-2">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Disposisi Sudah Selesai (SETTLED)</span>
                </div>
                {selectedItem.dispositionActions?.[0] && (
                  <div className="text-[11px] space-y-1 text-emerald-700">
                    <p>
                      Aksi: <strong>{selectedItem.dispositionActions[0].actionType}</strong> ➔ Bin{' '}
                      <strong>{selectedItem.dispositionActions[0].destinationBin?.code}</strong>
                    </p>
                    {selectedItem.dispositionActions[0].merchantDispatchTrackingNumber && (
                      <p>
                        Resi Return Seller:{' '}
                        <strong className="font-mono">
                          {selectedItem.dispositionActions[0].merchantDispatchTrackingNumber}
                        </strong>
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      Keputusan Disposisi
                    </label>
                    <select
                      value={actionType}
                      onChange={(e) => handleActionTypeChange(e.target.value as DispositionType)}
                      className="w-full px-3 py-2 rounded-md border border-slate-300 text-xs bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                    >
                      {ACTION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      Bin Tujuan Gudang
                    </label>
                    <select
                      value={destinationBinId}
                      onChange={(e) => setDestinationBinId(e.target.value)}
                      className="w-full px-3 py-2 rounded-md border border-slate-300 text-xs bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                    >
                      {bins.map((bin) => (
                        <option key={bin.id} value={bin.id}>
                          {bin.code} — {bin.label} ({bin.currentOccupancy}/{bin.capacity})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {(actionType === 'RETURN_TO_MERCHANT' || actionType === 'RETURN_TO_CUSTOMER') && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-[#0A66C2]" />
                      Nomor Resi Pengiriman ke Seller/Customer (Opsional)
                    </label>
                    <input
                      type="text"
                      value={merchantTracking}
                      onChange={(e) => setMerchantTracking(e.target.value)}
                      placeholder="Contoh: RTM-JNE-8829100"
                      className="w-full px-3 py-2 rounded-md border border-slate-300 text-xs font-mono focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Catatan Eksekusi Disposisi
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Catatan pemindahan bin atau instruksi tambahan..."
                    className="w-full px-3 py-2 rounded-md border border-slate-300 text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                  />
                </div>

                {successMessage && (
                  <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{successMessage}</span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSelectedOrder(null);
                      setSelectedItem(null);
                    }}
                  >
                    Tutup
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleExecute}
                    disabled={isSubmitting || !destinationBinId}
                    className="bg-[#0A66C2] hover:bg-[#084e96] text-white flex items-center gap-1.5"
                  >
                    <Boxes className="w-4 h-4" />
                    {isSubmitting ? 'Memproses...' : 'Eksekusi Disposisi & Pindahkan ke Bin'}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Queue Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Daftar Barang Siap Disposisi
            </span>
            <span className="text-xs font-mono text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
              {filteredOrders.length} Paket
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-xs">
              {[
                { key: 'PENDING', label: 'Menunggu Disposisi' },
                { key: 'SETTLED', label: 'Selesai (Settled)' },
                { key: 'ALL', label: 'Semua' },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => setStatusFilter(t.key as any)}
                  className={clsx(
                    'px-2.5 py-1 rounded font-medium transition-colors',
                    statusFilter === t.key
                      ? 'bg-[#0A66C2] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <select
              value={tradeTypeFilter}
              onChange={(e) => setTradeTypeFilter(e.target.value as any)}
              className="text-xs px-2.5 py-1.5 rounded border border-slate-200 bg-white text-slate-700"
            >
              <option value="ALL">Semua Tipe Bisnis</option>
              <option value="TD">TD — Trade Discount (1P)</option>
              <option value="TC">TC — Trade Consignment (FBB)</option>
              <option value="CC">CC — Commission (3P)</option>
            </select>

            <div className="relative">
              <input
                type="text"
                placeholder="Cari RMA / SKU..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="text-xs pl-7 pr-3 py-1.5 rounded border border-slate-200 bg-white w-44 focus:outline-hidden focus:ring-1 focus:ring-[#0A66C2]"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2 pointer-events-none" />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4">RMA Code</th>
                <th className="py-3 px-4">Product Name</th>
                <th className="py-3 px-4 text-center">Quantity</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">QC Grade</th>
                <th className="py-3 px-4">Recommendation / Result</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    Belum ada barang yang selesai di-Grade QC pada filter ini. Selesaikan inspeksi di menu QC & Inspection terlebih dahulu.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const item = order.returnItems[0];
                  const rec =
                    item?.currentGrade
                      ? DispositionService.determine(item.ownershipType, item.currentGrade)
                      : null;
                  const executed = item?.dispositionActions?.[0];

                  return (
                    <tr key={order.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {order.rmaNumber}
                        {order.weightKg ? (
                          <div className="text-[10px] font-normal text-slate-500">
                            Berat: {Number(order.weightKg).toFixed(2)} kg
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-medium text-slate-900 truncate">{item?.productName}</div>
                      </td>
                      <td className="py-3 px-4 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {item?.quantity ?? 1}
                      </td>
                      <td className="py-3 px-4">
                        <TradeTypeBadge type={order.tradeType} merchantName={item?.merchantName} />
                      </td>
                      <td className="py-3 px-4">
                        <GradeBadge grade={item?.currentGrade} />
                      </td>
                      <td className="py-3 px-4">
                        {executed ? (
                          <div className="flex items-center gap-1.5">
                            <DispositionBadge action={executed.actionType} />
                            <ArrowRight className="w-3 h-3 text-slate-400" />
                            <span className="font-mono text-[11px] font-semibold text-slate-700">
                              {executed.destinationBin?.code}
                            </span>
                          </div>
                        ) : rec ? (
                          <DispositionBadge action={rec.actionType} />
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge status={order.status} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSelectOrder(order)}
                          className="text-xs h-7"
                        >
                          {order.status === RmaStatus.SETTLED ? 'Detail' : 'Routing Bin'}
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
