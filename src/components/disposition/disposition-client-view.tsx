'use client';

import type { PutawayItem } from '@/types/views';
import React, { useState } from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import Link from 'next/link';
import { ArrowRight, PackageCheck, Search } from 'lucide-react';
import { clsx } from 'clsx';
import {
  TradeTypeBadge,
  StatusBadge,
  GradeBadge,
  DispositionBadge,
} from '@/components/ui/badge';
import { PutawayPanel, type PutawayBin } from '@/components/disposition/putaway-panel';
import { DispositionType, InspectionGrade, RmaStatus, TradeType } from '@/types/domain';
import { effectiveWeightKg } from '@/lib/sc-checklist';
import { formatKg } from '@/lib/surat-jalan';

interface DispositionItem {
  sku: string;
  productName: string;
  quantity: number;
  merchantName: string | null;
  currentGrade: InspectionGrade | null;
  dispositionActions: Array<{
    actionType: DispositionType;
    destinationBin: { code: string } | null;
  }>;
}

interface DispositionOrder {
  id: string;
  rmaNumber: string;
  trackingNumber: string;
  tradeType: TradeType;
  status: RmaStatus;
  weightKg: number | null;
  scActualWeightKg: number | null;
  returnItems: DispositionItem[];
}

interface DispositionClientViewProps {
  orders: DispositionOrder[];
  bins: PutawayBin[];
  putawayItems: PutawayItem[];
  pendingChecklistCount: number;
}

export function DispositionClientView({
  orders,
  bins,
  putawayItems,
  pendingChecklistCount,
}: DispositionClientViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [tradeTypeFilter, setTradeTypeFilter] = useState<'ALL' | TradeType>('ALL');
  const [statusFilter, setStatusFilter] = useUrlTab('status', ['PENDING', 'SETTLED', 'ALL'], 'PENDING');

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

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Stock Control &amp; Putaway Storage
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Taruh barang yang sudah diterima dari QC ke rak, dikelompokkan per storage hasil QC.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              Menunggu Putaway
            </span>
            <span className="text-base font-bold text-amber-600 font-mono">
              {putawayItems.length} <span className="text-xs text-slate-400 font-normal">barang</span>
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

      {/* Manifest QC yang masih menunggu checklist Stock Control */}
      {pendingChecklistCount > 0 && (
        <div className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-900">
            <PackageCheck className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong>{pendingChecklistCount} manifest QC</strong> menunggu checklist Stock Control di area QC
              sebelum barang bisa di-putaway.
            </span>
          </div>
          <Link
            href="/qc-handover?lane=SC&sc=VALIDATE"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0A66C2] text-white font-semibold hover:bg-[#084e96] transition-colors"
          >
            Buka Checklist SC
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      <PutawayPanel items={putawayItems} bins={bins} />

      {/* Queue Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Daftar RMA di Stock Control
            </span>
            <span className="text-xs font-mono text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
              {filteredOrders.length} RMA
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-xs">
              {[
                { key: 'PENDING', label: 'Belum Selesai' },
                { key: 'SETTLED', label: 'Selesai (Settled)' },
                { key: 'ALL', label: 'Semua' },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => setStatusFilter(t.key as typeof statusFilter)}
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
              onChange={(e) => setTradeTypeFilter(e.target.value as typeof tradeTypeFilter)}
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
                <th className="py-3 px-4">Disposisi &amp; Bin</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    Tidak ada RMA pada filter ini.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const item = order.returnItems[0];
                  const executed = item?.dispositionActions?.[0];

                  return (
                    <tr key={order.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {order.rmaNumber}
                        <div className="text-[10px] font-normal text-slate-500">
                          Berat: {formatKg(effectiveWeightKg(order))}
                        </div>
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
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge status={order.status} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Link
                          href={`/rma/${encodeURIComponent(order.rmaNumber)}`}
                          className="font-semibold text-[#0A66C2] hover:underline"
                        >
                          Detail
                        </Link>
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
