'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Database,
  Calendar,
  Search,
  AlertCircle,
  Loader2,
  Package,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MasterDataImport } from '@/components/master-data/master-data-import';
import { TradeTypeBadge, StatusBadge } from '@/components/ui/badge';
import type { TradeType, RmaStatus } from '@/types/domain';

interface MasterRmaItemRecord {
  id: string;
  sku: string;
  productName: string;
  quantity: number;
  tradeType: TradeType;
  ownershipType: string;
  merchantName: string | null;
}

interface MasterRmaOrderRecord {
  id: string;
  rmaNumber: string;
  trackingNumber: string;
  courierName: string;
  senderName: string;
  senderContact: string;
  tradeType: TradeType;
  expectedKoli: number;
  returnReason: string | null;
  warehouseCode: string;
  createdAt: string;
  items: MasterRmaItemRecord[];
  wrmsStatus?: {
    exists: boolean;
    status?: RmaStatus;
    isHandoverComplete?: boolean;
    handoverAt?: string | null;
    needsReQc?: boolean;
    shipmentCount?: number;
  };
}

function toInputDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPresetRange(daysOffsetEnd: number, spanDays: number) {
  const end = new Date();
  end.setDate(end.getDate() - daysOffsetEnd);
  const start = new Date(end);
  start.setDate(start.getDate() - (spanDays - 1));
  return {
    startDate: toInputDate(start),
    endDate: toInputDate(end),
  };
}

export function MasterDataClientView() {
  const defaultRange = getPresetRange(0, 7);
  const [startDate, setStartDate] = useState(defaultRange.startDate);
  const [endDate, setEndDate] = useState(defaultRange.endDate);
  const [tradeTypeFilter, setTradeTypeFilter] = useState<'ALL' | TradeType>('ALL');
  const [search, setSearch] = useState('');

  const [orders, setOrders] = useState<MasterRmaOrderRecord[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadedRangeLabel, setLoadedRangeLabel] = useState<string | null>(null);

  const validateDateRange = (startStr: string, endStr: string): string | null => {
    if (!startStr || !endStr) return 'Tanggal mulai dan tanggal akhir wajib diisi.';
    const start = new Date(`${startStr}T00:00:00`);
    const end = new Date(`${endStr}T23:59:59.999`);
    if (end < start) return 'Tanggal akhir tidak boleh lebih kecil dari tanggal mulai.';
    const diffDays = (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24);
    if (diffDays > 7) {
      return 'Rentang tanggal maksimal 7 hari (1 minggu) agar query tetap ringan.';
    }
    return null;
  };

  const rangeValidationError = validateDateRange(startDate, endDate);

  const fetchMasterData = async (
    overrideStart?: string,
    overrideEnd?: string
  ) => {
    const targetStart = overrideStart ?? startDate;
    const targetEnd = overrideEnd ?? endDate;

    const validationErr = validateDateRange(targetStart, targetEnd);
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        startDate: targetStart,
        endDate: targetEnd,
        tradeType: tradeTypeFilter,
      });
      if (search.trim()) {
        params.set('search', search.trim());
      }

      const res = await fetch(`/api/master-data?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Gagal memuat Master Data.');
        return;
      }

      setOrders(json.data || []);
      setHasLoadedOnce(true);
      setLoadedRangeLabel(`${targetStart} s/d ${targetEnd}`);
    } catch (err) {
      console.error(err);
      setErrorMsg('Terjadi kesalahan jaringan saat mengambil Master Data.');
    } finally {
      setIsLoading(false);
    }
  };

  const applyPreset = (daysOffsetEnd: number) => {
    const range = getPresetRange(daysOffsetEnd, 7);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setErrorMsg(null);
  };

  const tdCount = orders.filter((o) => o.tradeType === 'TD').length;
  const tcCount = orders.filter((o) => o.tradeType === 'TC').length;
  const ccCount = orders.filter((o) => o.tradeType === 'CC').length;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header Banner */}
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Master Data RMA (Referensi Pusat)
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                <ShieldCheck className="w-3 h-3" />
                Super Admin Only
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Simulasi data referensi OMS/ERP sebelum paket tiba di gudang. Pilih rentang tanggal maksimal <strong>1 minggu (7 hari)</strong> untuk menampilkan data.
            </p>
          </div>
        </div>

        <MasterDataImport />

        {/* Datepicker & Filter Controls */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchMasterData();
          }}
          className="pt-3 border-t border-slate-100 space-y-3"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 font-medium">Preset Cepat (1 Minggu):</span>
            <button
              type="button"
              onClick={() => applyPreset(0)}
              className="px-2.5 py-1 rounded bg-slate-100 hover:bg-blue-50 hover:text-[#0A66C2] text-slate-700 font-medium transition-colors"
            >
              7 Hari Terakhir
            </button>
            <button
              type="button"
              onClick={() => applyPreset(7)}
              className="px-2.5 py-1 rounded bg-slate-100 hover:bg-blue-50 hover:text-[#0A66C2] text-slate-700 font-medium transition-colors"
            >
              Minggu Sebelumnya
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-3 space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                Tanggal Mulai
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                  className="w-full h-9 pl-8 pr-3 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]"
                />
              </div>
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                Tanggal Akhir (Maks. +7 Hari)
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                  className="w-full h-9 pl-8 pr-3 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]"
                />
              </div>
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                Tipe Bisnis
              </label>
              <select
                value={tradeTypeFilter}
                onChange={(e) => setTradeTypeFilter(e.target.value as typeof tradeTypeFilter)}
                className="w-full h-9 px-2.5 bg-white border border-slate-300 rounded-md text-xs text-slate-700 focus:outline-none focus:border-[#0A66C2]"
              >
                <option value="ALL">Semua (TD/TC/CC)</option>
                <option value="TD">TD — 1P Blibli</option>
                <option value="TC">TC — FBB</option>
                <option value="CC">CC — 3P Merchant</option>
              </select>
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                Cari RMA / AWB / SKU
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Opsional..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full h-9 pl-8 pr-2.5 bg-white border border-slate-300 rounded-md text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#0A66C2]"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={Boolean(rangeValidationError) || isLoading}
                isLoading={isLoading}
                className="w-full h-9 gap-1.5"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Tampilkan Data</span>
              </Button>
            </div>
          </div>

          {(rangeValidationError || errorMsg) && (
            <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{rangeValidationError || errorMsg}</span>
            </div>
          )}
        </form>
      </div>

      {/* Idle State (Before First Fetch) */}
      {!hasLoadedOnce && !isLoading && (
        <div className="p-12 rounded-lg bg-white border-2 border-dashed border-slate-200 text-center space-y-2.5">
          <Calendar className="w-9 h-9 text-slate-300 mx-auto" />
          <div className="text-sm font-semibold text-slate-700">
            Data Belum Ditampilkan (Lazy Load)
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Untuk menjaga performa aplikasi, Master Data tidak dimuat otomatis saat halaman dibuka. Pilih rentang tanggal maksimal 1 minggu di atas lalu klik <strong>Tampilkan Data</strong>.
          </p>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="p-12 rounded-lg bg-white border border-slate-200 text-center space-y-2">
          <Loader2 className="w-7 h-7 text-[#0A66C2] animate-spin mx-auto" />
          <div className="text-xs font-medium text-slate-600">
            Mengambil Master Data RMA periode {startDate} s/d {endDate}...
          </div>
        </div>
      )}

      {/* Results Table */}
      {hasLoadedOnce && !isLoading && (
        <div className="space-y-4">
          {/* Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-white border border-slate-200 text-xs">
            <div className="flex items-center gap-2 text-slate-700">
              <Package className="w-4 h-4 text-[#0A66C2]" />
              <span>
                Menampilkan <strong className="font-mono text-slate-900">{orders.length}</strong> data Master RMA
                {loadedRangeLabel && (
                  <span className="text-slate-500"> (Periode {loadedRangeLabel})</span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-[11px]">
              <span className="px-2 py-0.5 rounded bg-blue-50 text-[#0A66C2] border border-blue-200">
                TD: {tdCount}
              </span>
              <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                TC: {tcCount}
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                CC: {ccCount}
              </span>
            </div>
          </div>

          <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600 font-semibold bg-slate-50/80">
                    <th className="py-3 px-4">KODE RMA & RESI</th>
                    <th className="py-3 px-4">EKSPEDISI & KOLI</th>
                    <th className="py-3 px-4">TIPE BISNIS</th>
                    <th className="py-3 px-4">RINCIAN BARANG (SKU)</th>
                    <th className="py-3 px-4">CUSTOMER & ALASAN</th>
                    <th className="py-3 px-4">STATUS WRMS</th>
                    <th className="py-3 px-4">TANGGAL MASTER</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-sans">
                  {orders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        Tidak ada Master Data RMA pada rentang tanggal tersebut.
                      </td>
                    </tr>
                  ) : (
                    orders.map((order) => {
                      const firstItem = order.items[0];
                      return (
                        <tr key={order.id} className="hover:bg-slate-50/70 transition-colors align-top">
                          <td className="py-3 px-4 whitespace-nowrap">
                            {order.wrmsStatus?.exists ? (
                              <Link
                                href={`/rma/${encodeURIComponent(order.rmaNumber)}`}
                                className="inline-flex items-center gap-1 font-mono font-bold text-sm text-[#0A66C2] hover:underline"
                              >
                                <span>{order.rmaNumber}</span>
                                <ExternalLink className="w-3 h-3" />
                              </Link>
                            ) : (
                              <div className="font-mono font-bold text-sm text-[#0A66C2]">
                                {order.rmaNumber}
                              </div>
                            )}
                            <div className="font-mono text-[11px] text-slate-600">
                              {order.trackingNumber}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-semibold text-slate-800">{order.courierName}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {order.expectedKoli} Koli • {order.warehouseCode}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <TradeTypeBadge
                              type={order.tradeType}
                              merchantName={firstItem?.merchantName}
                            />
                          </td>
                          <td className="py-3 px-4 max-w-xs space-y-1">
                            {order.items.map((it) => (
                              <div key={it.id} className="text-xs">
                                <div className="font-medium text-slate-900 truncate" title={it.productName}>
                                  {it.productName}
                                </div>
                                <div className="font-mono text-[10px] text-slate-500">
                                  {it.sku} • {it.quantity} pcs
                                </div>
                              </div>
                            ))}
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            <div className="font-medium text-slate-800">{order.senderName}</div>
                            <div className="text-[11px] text-slate-500 italic">
                              {order.returnReason || '—'}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {order.wrmsStatus?.exists && order.wrmsStatus.status ? (
                              <div className="space-y-1">
                                <StatusBadge status={order.wrmsStatus.status} />
                                {order.wrmsStatus.shipmentCount && order.wrmsStatus.shipmentCount > 1 && (
                                  <div className="text-[10px] font-mono font-semibold text-amber-700">
                                    {order.wrmsStatus.shipmentCount}x Kedatangan
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-500 border border-slate-200">
                                Belum Diterima
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-slate-600">
                            {new Date(order.createdAt).toLocaleString('id-ID', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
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
      )}
    </div>
  );
}
