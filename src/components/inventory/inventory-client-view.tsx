'use client';

import React, { useState } from 'react';
import { Boxes, Search, Package } from 'lucide-react';
import { clsx } from 'clsx';
import { TradeTypeBadge, GradeBadge, StatusBadge } from '@/components/ui/badge';
import type { InspectionGrade, RmaStatus, TradeType } from '@/types/domain';

interface BinItem {
  id: string;
  sku: string;
  productName: string;
  quantity: number;
  tradeType: TradeType;
  merchantName: string | null;
  currentGrade: InspectionGrade | null;
  returnOrder: {
    rmaNumber: string;
    status: RmaStatus;
  };
}

interface InventoryBinData {
  id: string;
  code: string;
  label: string;
  binType: string;
  capacity: number;
  currentOccupancy: number;
  currentItems: BinItem[];
}

export function InventoryClientView({ bins }: { bins: InventoryBinData[] }) {
  const [binTypeFilter, setBinTypeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBin, setSelectedBin] = useState<InventoryBinData | null>(bins[0] ?? null);

  const binTypes = Array.from(new Set(bins.map((b) => b.binType)));

  const filteredBins = bins.filter((bin) => {
    if (binTypeFilter !== 'ALL' && bin.binType !== binTypeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        bin.code.toLowerCase().includes(q) ||
        bin.label.toLowerCase().includes(q) ||
        bin.currentItems.some(
          (it) =>
            it.sku.toLowerCase().includes(q) ||
            it.productName.toLowerCase().includes(q) ||
            it.returnOrder.rmaNumber.toLowerCase().includes(q)
        )
      );
    }
    return true;
  });

  const totalCapacity = bins.reduce((acc, b) => acc + b.capacity, 0);
  const totalOccupied = bins.reduce((acc, b) => acc + b.currentOccupancy, 0);

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Inventory Bins & Kapasitas Rak
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Monitoring okupansi rak penyimpanan barang retur berdasarkan zona (Inbound, QC, Restock, Clearance, RTM, Karantina, Scrap).
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              Total Okupansi
            </span>
            <span className="text-base font-bold text-[#0A66C2] font-mono">
              {totalOccupied} <span className="text-xs text-slate-400 font-normal">/ {totalCapacity} unit</span>
            </span>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-lg border border-slate-200 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setBinTypeFilter('ALL')}
            className={clsx(
              'px-2.5 py-1 rounded text-xs font-medium transition-colors',
              binTypeFilter === 'ALL'
                ? 'bg-[#0A66C2] text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            )}
          >
            Semua Zona ({bins.length})
          </button>
          {binTypes.map((bt) => (
            <button
              key={bt}
              onClick={() => setBinTypeFilter(bt)}
              className={clsx(
                'px-2.5 py-1 rounded text-xs font-medium transition-colors',
                binTypeFilter === bt
                  ? 'bg-[#0A66C2] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              )}
            >
              {bt.replace(/_/g, ' ')}
            </button>
          ))}
        </div>

        <div className="relative">
          <input
            type="text"
            placeholder="Cari kode bin, SKU, RMA..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="text-xs pl-7 pr-3 py-1.5 rounded border border-slate-200 bg-white w-56 focus:outline-hidden focus:ring-1 focus:ring-[#0A66C2]"
          />
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2 pointer-events-none" />
        </div>
      </div>

      {/* Grid Bin Cards + Selected Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
          {filteredBins.map((bin) => {
            const pct = bin.capacity > 0 ? Math.min(100, Math.round((bin.currentOccupancy / bin.capacity) * 100)) : 0;
            const isSelected = selectedBin?.id === bin.id;

            return (
              <button
                key={bin.id}
                onClick={() => setSelectedBin(bin)}
                className={clsx(
                  'p-4 rounded-lg border text-left transition-all bg-white shadow-xs',
                  isSelected
                    ? 'border-[#0A66C2] ring-2 ring-[#0A66C2]/15'
                    : 'border-slate-200 hover:border-slate-300'
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-sm text-slate-900">{bin.code}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                    {bin.binType}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1 truncate">{bin.label}</p>

                <div className="mt-3 space-y-1">
                  <div className="flex justify-between text-[11px] font-mono">
                    <span className="text-slate-500">{bin.currentItems.length} SKU</span>
                    <span className="font-semibold text-slate-800">
                      {bin.currentOccupancy}/{bin.capacity} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={clsx(
                        'h-full rounded-full transition-all',
                        pct >= 85 ? 'bg-rose-500' : pct >= 50 ? 'bg-amber-500' : 'bg-[#0A66C2]'
                      )}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Bin Contents */}
        <div className="lg:col-span-5 bg-white rounded-lg border border-slate-200 shadow-xs p-5 space-y-4 h-fit">
          {selectedBin ? (
            <>
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <span className="font-mono font-bold text-base text-slate-900 flex items-center gap-2">
                    <Boxes className="w-4 h-4 text-[#0A66C2]" />
                    {selectedBin.code}
                  </span>
                  <p className="text-xs text-slate-500 mt-0.5">{selectedBin.label}</p>
                </div>
                <span className="text-xs font-mono font-semibold text-[#0A66C2] bg-blue-50 px-2 py-1 rounded border border-blue-200">
                  {selectedBin.currentOccupancy}/{selectedBin.capacity}
                </span>
              </div>

              {selectedBin.currentItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  <Package className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                  Bin ini masih kosong.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                  {selectedBin.currentItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">
                          {item.returnOrder.rmaNumber}
                        </span>
                        <StatusBadge status={item.returnOrder.status} />
                      </div>
                      <p className="font-medium text-slate-800">{item.productName}</p>
                      <div className="flex items-center justify-between pt-1">
                        <span className="font-mono text-[11px] text-slate-500">
                          {item.sku} • {item.quantity} pcs
                        </span>
                        <div className="flex items-center gap-1.5">
                          <TradeTypeBadge type={item.tradeType} />
                          <GradeBadge grade={item.currentGrade} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="py-10 text-center text-xs text-slate-400">
              Pilih bin untuk melihat daftar barang di dalamnya.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
