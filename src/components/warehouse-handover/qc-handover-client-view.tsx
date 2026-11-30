'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Scale,
  ScanBarcode,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Send,
  FileText,
  PackageCheck,
  Clock,
  Loader2,
  Plus,
} from 'lucide-react';
import { clsx } from 'clsx';
import { Button } from '@/components/ui/button';

interface StaffOption {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface ReadyQueueEntry {
  entryKey: string;
  orderId: string;
  shipmentId: string | null;
  rmaNumber: string;
  trackingNumber: string;
  shipmentLabel: string;
  productName: string;
  sku: string;
  quantity: number;
  qcCategoryLabel: string;
  qcActionLabel: string;
  inspectorName: string;
}

interface SessionHandoverItem extends ReadyQueueEntry {
  weightKg: number;
}

interface QcHandoverClientViewProps {
  initialReadyOrders: any[];
  initialManifests: any[];
  staff: StaffOption[];
}

function flattenReadyOrders(orders: any[]): ReadyQueueEntry[] {
  return orders.flatMap((order) => {
    const firstItem = order.returnItems?.[0];
    const shipments: any[] = order.shipments || [];

    if (shipments.length > 0) {
      return shipments
        .filter(
          (sh) =>
            !sh.warehouseHandoverAt &&
            ((sh.inspectionRecords && sh.inspectionRecords.length > 0) ||
              (firstItem?.inspectionRecords && firstItem.inspectionRecords.length > 0))
        )
        .map((sh) => {
          const rec =
            sh.inspectionRecords?.[0] ||
            firstItem?.inspectionRecords?.find((r: any) => r.shipmentId === sh.id) ||
            (sh.shipmentSeq === 1 ? firstItem?.inspectionRecords?.[0] : null);
          const label =
            sh.shipmentType === 'RETURN_FROM_SC'
              ? `Balikan SC #${sh.shipmentSeq}`
              : sh.shipmentType === 'RETURN_FROM_MP'
                ? `Balikan MP #${sh.shipmentSeq}`
                : sh.shipmentType === 'SUPPLEMENTARY'
                  ? `Susulan #${sh.shipmentSeq}`
                  : 'Utama';

          return {
            entryKey: `sh-${sh.id}`,
            orderId: order.id,
            shipmentId: sh.id,
            rmaNumber: order.rmaNumber,
            trackingNumber: sh.trackingNumber,
            shipmentLabel: label,
            productName: firstItem?.productName || '—',
            sku: firstItem?.sku || '—',
            quantity: firstItem?.quantity || 1,
            qcCategoryLabel: rec?.qcCategoryLabel || rec?.grade || '—',
            qcActionLabel: rec?.qcActionLabel || '—',
            inspectorName: rec?.inspector?.name || 'Petugas QC',
          };
        });
    }

    if (order.warehouseHandoverAt) return [];
    const rec = firstItem?.inspectionRecords?.[0];
    if (!rec) return [];

    return [
      {
        entryKey: `ord-${order.id}`,
        orderId: order.id,
        shipmentId: null,
        rmaNumber: order.rmaNumber,
        trackingNumber: order.trackingNumber,
        shipmentLabel: 'Utama',
        productName: firstItem?.productName || '—',
        sku: firstItem?.sku || '—',
        quantity: firstItem?.quantity || 1,
        qcCategoryLabel: rec.qcCategoryLabel || rec.grade || '—',
        qcActionLabel: rec.qcActionLabel || '—',
        inspectorName: rec.inspector?.name || 'Petugas QC',
      },
    ];
  });
}

export function QcHandoverClientView({
  initialReadyOrders,
  initialManifests,
  staff,
}: QcHandoverClientViewProps) {
  const router = useRouter();
  const readyEntries = flattenReadyOrders(initialReadyOrders);
  const manifests = initialManifests;

  const [activeTab, setActiveTab] = useState<'WEIGH' | 'HISTORY'>('WEIGH');
  const [selectedScId, setSelectedScId] = useState<string>(() => {
    const op = staff.find((u) => u.role === 'OPERATOR' || u.role === 'WAREHOUSE_LEAD');
    return op?.id || staff[0]?.id || '';
  });
  const [manifestNotes, setManifestNotes] = useState('');

  // Scan & Weigh state
  const [scanCode, setScanCode] = useState('');
  const [matchedEntry, setMatchedEntry] = useState<ReadyQueueEntry | null>(null);
  const [weightInput, setWeightInput] = useState('');
  const [sessionItems, setSessionItems] = useState<SessionHandoverItem[]>([]);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const scanInputRef = useRef<HTMLInputElement>(null);
  const weightInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeTab === 'WEIGH') {
      scanInputRef.current?.focus();
    }
  }, [activeTab]);

  const handleSelectForWeigh = (entry: ReadyQueueEntry) => {
    if (sessionItems.some((it) => it.entryKey === entry.entryKey)) {
      setFeedback({
        type: 'error',
        message: `Paket ${entry.rmaNumber} (${entry.shipmentLabel}) sudah masuk daftar sesi serah terima.`,
      });
      return;
    }
    setFeedback(null);
    setMatchedEntry(entry);
    setScanCode(entry.rmaNumber);
    setWeightInput('');
    setTimeout(() => {
      weightInputRef.current?.focus();
      weightInputRef.current?.select();
    }, 30);
  };

  const handleScanEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = scanCode.trim().toUpperCase();
    if (!code) return;

    const found = readyEntries.find(
      (entry) =>
        !sessionItems.some((s) => s.entryKey === entry.entryKey) &&
        (entry.rmaNumber.toUpperCase() === code ||
          entry.trackingNumber.toUpperCase() === code)
    );

    if (!found) {
      setFeedback({
        type: 'error',
        message: `Kode "${code}" tidak ditemukan di daftar barang siap serah terima QC → SC (atau sudah masuk sesi).`,
      });
      setMatchedEntry(null);
      return;
    }

    handleSelectForWeigh(found);
  };

  const handleAddWeighedItem = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!matchedEntry) {
      setFeedback({
        type: 'error',
        message: 'Scan atau pilih barang terlebih dahulu sebelum memasukkan berat.',
      });
      scanInputRef.current?.focus();
      return;
    }

    const parsedWeight = parseFloat(weightInput.replace(',', '.'));
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0) {
      setFeedback({
        type: 'error',
        message: 'Masukkan berat produk (kg) yang valid (> 0).',
      });
      weightInputRef.current?.focus();
      return;
    }

    setSessionItems((prev) => [
      ...prev,
      { ...matchedEntry, weightKg: Number(parsedWeight.toFixed(3)) },
    ]);
    setFeedback({
      type: 'success',
      message: `${matchedEntry.rmaNumber} (${parsedWeight.toFixed(2)} kg) ditambahkan ke daftar serah terima.`,
    });

    setMatchedEntry(null);
    setScanCode('');
    setWeightInput('');
    setTimeout(() => scanInputRef.current?.focus(), 30);
  };

  const handleWeightKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddWeighedItem();
    }
  };

  const handleSubmitManifest = async () => {
    if (!selectedScId) {
      setFeedback({
        type: 'error',
        message: 'Pilih nama Petugas Stock Control penerima terlebih dahulu.',
      });
      return;
    }
    if (sessionItems.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Tambahkan minimal 1 barang & beratnya sebelum submit manifest.',
      });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch('/api/warehouse-handover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          receivedByScId: selectedScId,
          notes: manifestNotes,
          items: sessionItems.map((it) => ({
            shipmentId: it.shipmentId,
            orderId: it.orderId,
            weightKg: it.weightKg,
          })),
        }),
      });
      const json = await res.json();

      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: json.error || 'Gagal membuat manifest serah terima QC → Stock Control.',
        });
        return;
      }

      setSessionItems([]);
      setManifestNotes('');
      setFeedback({
        type: 'success',
        message:
          json.message ||
          'Manifest serah terima QC → Stock Control berhasil dibuat!',
      });
      router.refresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat menyimpan serah terima.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalSessionWeight = sessionItems.reduce((acc, it) => acc + it.weightKg, 0);
  const availableReadyEntries = readyEntries.filter(
    (e) => !sessionItems.some((s) => s.entryKey === e.entryKey)
  );

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Serah Terima QC → Stock Control
            </h1>
            <span className="text-xs px-2 py-0.5 rounded font-mono bg-blue-50 text-[#0A66C2] font-semibold border border-blue-200">
              Timbang &amp; Manifest (kg)
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Scan barang selesai QC, timbang berat produk (kg) bersama tim Stock Control, lalu terbitkan manifest serah terima.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              Siap Diserahkan
            </span>
            <span className="text-base font-bold text-[#0A66C2] font-mono">
              {readyEntries.length}{' '}
              <span className="text-xs text-slate-400 font-normal">paket</span>
            </span>
          </div>
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              Total Manifest
            </span>
            <span className="text-base font-bold text-emerald-600 font-mono">
              {manifests.length}{' '}
              <span className="text-xs text-slate-400 font-normal">dokumen</span>
            </span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('WEIGH')}
          className={clsx(
            'inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors -mb-px',
            activeTab === 'WEIGH'
              ? 'border-[#0A66C2] text-[#0A66C2]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          )}
        >
          <Scale className="w-4 h-4" />
          <span>Meja Timbang &amp; Serah Terima</span>
          {readyEntries.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-blue-50 text-[#0A66C2] border border-blue-200">
              {readyEntries.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('HISTORY')}
          className={clsx(
            'inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors -mb-px',
            activeTab === 'HISTORY'
              ? 'border-[#0A66C2] text-[#0A66C2]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          )}
        >
          <FileText className="w-4 h-4" />
          <span>Riwayat Manifest QC → SC ({manifests.length})</span>
        </button>
      </div>

      {feedback && (
        <div
          className={clsx(
            'p-3 rounded-md border text-xs flex items-center gap-2',
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          )}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {activeTab === 'WEIGH' ? (
        <div className="space-y-6">
          {/* Panel Scan + Input Berat */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Kiri: Form Scan & Timbang */}
            <div className="lg:col-span-5 bg-white rounded-lg border border-slate-200 p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <ScanBarcode className="w-4 h-4 text-[#0A66C2]" />
                <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Scan &amp; Input Berat Produk (kg)
                </h2>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                    1. Scan Kode RMA / No. Resi
                  </label>
                  <input
                    ref={scanInputRef}
                    type="text"
                    value={scanCode}
                    onChange={(e) => setScanCode(e.target.value)}
                    onKeyDown={handleScanEnter}
                    placeholder="Scan RMA / Resi lalu tekan Enter..."
                    className="w-full px-3 py-2 rounded border border-slate-300 font-mono text-xs bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                  />
                </div>

                {matchedEntry && (
                  <div className="p-3 rounded bg-blue-50/50 border border-blue-200 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-[#0A66C2]">
                        {matchedEntry.rmaNumber} ({matchedEntry.shipmentLabel})
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-white border border-blue-200 text-[10px] font-semibold text-[#0A66C2]">
                        {matchedEntry.qcCategoryLabel}
                      </span>
                    </div>
                    <div className="font-medium text-slate-900">
                      {matchedEntry.productName}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {matchedEntry.sku} • {matchedEntry.quantity} pcs
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                    2. Berat Timbangan Aktual (kg)
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        ref={weightInputRef}
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={weightInput}
                        onChange={(e) => setWeightInput(e.target.value)}
                        onKeyDown={handleWeightKeyDown}
                        placeholder="Contoh: 1.25"
                        className="w-full px-3 py-2 pr-10 rounded border border-slate-300 font-mono text-sm focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                      />
                      <span className="absolute right-3 top-2.5 text-xs font-mono text-slate-400">
                        kg
                      </span>
                    </div>
                    <Button type="button" onClick={() => handleAddWeighedItem()}>
                      <Plus className="w-4 h-4 mr-1" />
                      Tambah
                    </Button>
                  </div>
                </div>
              </div>

              <hr className="border-slate-200" />

              {/* Info Petugas Stock Control & Submit */}
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                    Petugas Stock Control (Penerima)
                  </label>
                  <select
                    value={selectedScId}
                    onChange={(e) => setSelectedScId(e.target.value)}
                    className="w-full px-3 py-2 rounded border border-slate-300 text-xs bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                  >
                    {staff.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.role})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                    Catatan Manifest (Opsional)
                  </label>
                  <input
                    type="text"
                    value={manifestNotes}
                    onChange={(e) => setManifestNotes(e.target.value)}
                    placeholder="Contoh: Serah terima shift pagi"
                    className="w-full px-3 py-2 rounded border border-slate-300 text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                  />
                </div>

                <Button
                  type="button"
                  onClick={handleSubmitManifest}
                  disabled={isSubmitting || sessionItems.length === 0}
                  className="w-full"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4 mr-1.5" />
                  )}
                  <span>
                    Submit Manifest &amp; Serahkan ke SC ({sessionItems.length} Paket •{' '}
                    {totalSessionWeight.toFixed(2)} kg)
                  </span>
                </Button>
              </div>
            </div>

            {/* Kanan: Daftar Sesi Serah Terima */}
            <div className="lg:col-span-7 bg-white rounded-lg border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Daftar Sesi Serah Terima Saat Ini
                </h2>
                <span className="text-xs font-mono text-slate-600">
                  {sessionItems.length} paket •{' '}
                  <strong>{totalSessionWeight.toFixed(2)} kg</strong>
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-4">No. RMA</th>
                      <th className="py-2.5 px-4">Produk</th>
                      <th className="py-2.5 px-4">Hasil QC</th>
                      <th className="py-2.5 px-4 text-right">Berat (kg)</th>
                      <th className="py-2.5 px-4 text-right">Hapus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sessionItems.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-slate-400">
                          Belum ada barang di sesi ini. Scan RMA atau klik barang di tabel bawah untuk menimbang.
                        </td>
                      </tr>
                    ) : (
                      sessionItems.map((it) => (
                        <tr key={it.entryKey} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono font-bold text-[#0A66C2]">
                            {it.rmaNumber}
                            <div className="text-[10px] font-normal text-slate-500">
                              {it.shipmentLabel}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 max-w-xs">
                            <div className="font-medium text-slate-900 truncate">
                              {it.productName}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500">
                              {it.sku} • {it.quantity} pcs
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-[#0A66C2] border border-blue-200 text-[10px] font-semibold">
                              {it.qcCategoryLabel}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900">
                            {it.weightKg.toFixed(2)} kg
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setSessionItems((prev) =>
                                  prev.filter((p) => p.entryKey !== it.entryKey)
                                )
                              }
                              className="p-1 text-rose-500 hover:text-rose-700"
                              title="Hapus dari sesi"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Tabel Barang Selesai QC yang Siap Diserahkan */}
          <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Barang Selesai QC (Siap Diserahkan ke Stock Control)
              </h2>
              <span className="text-xs font-mono text-slate-500">
                {availableReadyEntries.length} paket menunggu
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                    <th className="py-2.5 px-4">Kode RMA &amp; Resi</th>
                    <th className="py-2.5 px-4">Produk &amp; SKU</th>
                    <th className="py-2.5 px-4">Hasil QC (Storage &amp; Action)</th>
                    <th className="py-2.5 px-4">Eksekutor QC</th>
                    <th className="py-2.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {availableReadyEntries.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Tidak ada barang selesai QC yang menunggu serah terima ke Stock Control.
                      </td>
                    </tr>
                  ) : (
                    availableReadyEntries.map((entry) => (
                      <tr key={entry.entryKey} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4">
                          <Link
                            href={`/rma/${encodeURIComponent(entry.rmaNumber)}`}
                            className="font-mono font-bold text-[#0A66C2] hover:underline"
                          >
                            {entry.rmaNumber}
                          </Link>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {entry.trackingNumber} • {entry.shipmentLabel}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 max-w-xs">
                          <div className="font-medium text-slate-900 truncate">
                            {entry.productName}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            {entry.sku} • {entry.quantity} pcs
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="inline-block px-2 py-0.5 rounded bg-blue-50 text-[#0A66C2] border border-blue-200 text-[10px] font-semibold">
                            {entry.qcCategoryLabel}
                          </span>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            → {entry.qcActionLabel}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 font-medium">
                          {entry.inspectorName}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleSelectForWeigh(entry)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0A66C2] text-[#0A66C2] bg-white hover:bg-blue-50 text-xs font-medium transition-colors"
                          >
                            <Scale className="w-3 h-3" />
                            <span>Timbang &amp; Serahkan</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* TAB RIWAYAT MANIFEST QC -> SC */
        <div className="space-y-4">
          {manifests.length === 0 ? (
            <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-xs text-slate-400">
              Belum ada manifest serah terima QC ke Stock Control.
            </div>
          ) : (
            manifests.map((mnf) => {
              const items =
                mnf.returnShipments?.length > 0
                  ? mnf.returnShipments.map((sh: any) => ({
                      key: sh.id,
                      rmaNumber: sh.returnOrder?.rmaNumber,
                      productName: sh.returnOrder?.returnItems?.[0]?.productName || '—',
                      sku: sh.returnOrder?.returnItems?.[0]?.sku || '—',
                      weightKg: sh.weightKg,
                      qcLabel: sh.inspectionRecords?.[0]?.qcCategoryLabel || '—',
                      receivedAt: sh.warehouseReceivedAt,
                    }))
                  : (mnf.returnOrders || []).map((ord: any) => ({
                      key: ord.id,
                      rmaNumber: ord.rmaNumber,
                      productName: ord.returnItems?.[0]?.productName || '—',
                      sku: ord.returnItems?.[0]?.sku || '—',
                      weightKg: ord.weightKg,
                      qcLabel: ord.returnItems?.[0]?.inspectionRecords?.[0]?.qcCategoryLabel || '—',
                      receivedAt: ord.warehouseReceivedAt,
                    }));

              return (
                <div
                  key={mnf.id}
                  className="bg-white rounded-lg border border-slate-200 overflow-hidden"
                >
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <span className="font-mono font-bold text-[#0A66C2]">
                        {mnf.manifestNumber}
                      </span>
                      <span
                        className={clsx(
                          'inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border',
                          mnf.scConfirmedAt
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        )}
                      >
                        {mnf.scConfirmedAt ? (
                          <>
                            <PackageCheck className="w-3 h-3" />
                            Diterima SC
                          </>
                        ) : (
                          <>
                            <Clock className="w-3 h-3" />
                            Menunggu Diterima SC
                          </>
                        )}
                      </span>
                      <span className="text-slate-500">
                        QC: <strong className="text-slate-700">{mnf.handedOverBy?.name}</strong> →
                        SC: <strong className="text-slate-700">{mnf.receivedByScName}</strong>
                      </span>
                    </div>

                    <div className="text-xs font-mono text-slate-700">
                      {mnf.totalPackages} paket • <strong>{Number(mnf.totalWeightKg || 0).toFixed(2)} kg</strong>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-[10px] uppercase text-slate-500 bg-slate-50/40">
                          <th className="py-2 px-4">No. RMA</th>
                          <th className="py-2 px-4">Produk &amp; SKU</th>
                          <th className="py-2 px-4">Kelompok Storage</th>
                          <th className="py-2 px-4 text-right">Berat (kg)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {items.map((it: any) => (
                          <tr key={it.key}>
                            <td className="py-2 px-4 font-mono font-bold text-[#0A66C2]">
                              <Link
                                href={`/rma/${encodeURIComponent(it.rmaNumber)}`}
                                className="hover:underline"
                              >
                                {it.rmaNumber}
                              </Link>
                            </td>
                            <td className="py-2 px-4">
                              <span className="font-medium text-slate-900">{it.productName}</span>{' '}
                              <span className="text-[10px] font-mono text-slate-500">
                                ({it.sku})
                              </span>
                            </td>
                            <td className="py-2 px-4">
                              <span className="px-2 py-0.5 rounded bg-blue-50 text-[#0A66C2] border border-blue-200 text-[10px] font-semibold">
                                {it.qcLabel}
                              </span>
                            </td>
                            <td className="py-2 px-4 text-right font-mono font-semibold text-slate-800">
                              {it.weightKg ? `${Number(it.weightKg).toFixed(2)} kg` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
