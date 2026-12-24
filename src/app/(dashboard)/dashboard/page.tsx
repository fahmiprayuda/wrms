import React from 'react';
import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import {
  Boxes,
  ScanBarcode,
  ClipboardCheck,
  CheckCircle2,
  ArrowUpRight,
  Clock,
  Truck,
} from 'lucide-react';
import { summarizeByType } from '@/lib/storage';
import { StatusBadge, OwnershipBadge, GradeBadge } from '@/components/ui/badge';
import type { ItemOwnership, RmaStatus, InspectionGrade } from '@/types/domain';

export default async function DashboardPage() {
  // Fetch real aggregated data from PostgreSQL
  const [
    totalOrders,
    receivedOrdersCount,
    underInspectionCount,
    gradedCount,
    settledCount,
    totalBins,
    recentOrders,
  ] = await Promise.all([
    prisma.returnOrder.count(),
    prisma.returnOrder.count({ where: { status: 'RECEIVED' } }),
    prisma.returnOrder.count({ where: { status: 'UNDER_INSPECTION' } }),
    prisma.returnOrder.count({ where: { status: 'GRADED' } }),
    prisma.returnOrder.count({ where: { status: 'SETTLED' } }),
    prisma.inventoryBin.findMany(),
    prisma.returnOrder.findMany({
      take: 6,
      orderBy: { createdAt: 'desc' },
      include: {
        returnItems: {
          include: {
            currentBin: true,
          },
        },
        receivedBy: {
          select: { name: true },
        },
      },
    }),
  ]);

  // Aggregate bin occupancies
  const totalBinCapacity = totalBins.reduce((acc, b) => acc + b.capacity, 0);
  const totalBinOccupancy = totalBins.reduce((acc, b) => acc + b.currentOccupancy, 0);
  const occupancyPercent = totalBinCapacity > 0 ? Math.round((totalBinOccupancy / totalBinCapacity) * 100) : 0;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-5 rounded-lg bg-white border border-slate-200 shadow-2xs">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Warehouse Control Dashboard
            </h1>
            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              Shift Aktif
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Monitoring arus retur barang (inbound), inspeksi QC grading, dan routing stok kepemilikan 1P / 3P / FBB.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Link
            href="/inbound"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#0A66C2] text-white font-semibold text-xs hover:bg-[#004182] transition-colors shadow-xs"
          >
            <ScanBarcode className="w-4 h-4" />
            <span>Scan Resi / Inbound</span>
          </Link>
          <Link
            href="/inspection"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-white text-slate-700 font-medium text-xs hover:bg-slate-50 transition-colors border border-slate-300 shadow-2xs"
          >
            <ClipboardCheck className="w-4 h-4 text-[#0A66C2]" />
            <span>Meja QC</span>
          </Link>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Inbound Staging */}
        <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between text-slate-600">
            <span className="text-xs font-semibold text-slate-600">Antrean Inbound</span>
            <div className="p-2 rounded bg-blue-50 text-[#0A66C2]">
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">{receivedOrdersCount}</span>
            <span className="text-xs text-slate-500 font-medium">Paket Masuk</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>Menunggu unboxing & scan</span>
          </div>
        </div>

        {/* Card 2: QC Inspection */}
        <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between text-slate-600">
            <span className="text-xs font-semibold text-slate-600">Proses Inspeksi QC</span>
            <div className="p-2 rounded bg-amber-50 text-amber-700">
              <ClipboardCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">{underInspectionCount}</span>
            <span className="text-xs text-slate-500 font-medium">Di Meja QC</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 flex items-center gap-1">
            <span>Grading Grade A / B / C / D</span>
          </div>
        </div>

        {/* Card 3: Ready for Disposition */}
        <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between text-slate-600">
            <span className="text-xs font-semibold text-slate-600">Menunggu Routing</span>
            <div className="p-2 rounded bg-indigo-50 text-indigo-700">
              <Boxes className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">{gradedCount}</span>
            <span className="text-xs text-slate-500 font-medium">Sudah di-Grade</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 flex items-center gap-1">
            <span>Strategy Pattern 1P / 3P / FBB</span>
          </div>
        </div>

        {/* Card 4: Settled / Completed */}
        <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between text-slate-600">
            <span className="text-xs font-semibold text-slate-600">Disposisi Selesai</span>
            <div className="p-2 rounded bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">{settledCount}</span>
            <span className="text-xs text-slate-500 font-medium">Terselesaikan</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 flex items-center gap-1">
            <span>Restock / Return / Scrap</span>
          </div>
        </div>
      </div>

      {/* Warehouse Bins Occupancy Quick Meter */}
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              Kapasitas Rak & Bin Gudang
            </span>
            <span className="text-xs text-slate-500">
              ({totalBins.length} Bins Aktif)
            </span>
          </div>
          <span className="text-xs font-semibold text-[#0A66C2]">
            {totalBinOccupancy} dari {totalBinCapacity} Unit Terisi ({occupancyPercent}%)
          </span>
        </div>
        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200 flex">
          <div
            className="bg-[#0A66C2] h-full transition-all duration-500 rounded-full"
            style={{ width: `${Math.min(occupancyPercent, 100)}%` }}
          />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 pt-1">
          {summarizeByType(totalBins).map((s) => (
            <Link
              key={s.binType}
              href={`/storage?type=${s.binType}`}
              className="p-2 rounded bg-slate-50 border border-slate-200 text-xs hover:border-[#0A66C2]"
            >
              <div className="text-slate-500 text-[11px] truncate">{s.label}</div>
              <div className="font-semibold text-slate-800 mt-0.5 text-xs">
                {s.occupied} / {s.capacity}
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* Recent Returns Table */}
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 tracking-tight">
              Daftar Tiket Retur Terbaru
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              RMA paket pengembalian barang yang sedang ditangani.
            </p>
          </div>

          <Link
            href="/inbound"
            className="text-xs font-semibold text-[#0A66C2] hover:text-[#004182] flex items-center gap-1"
          >
            <span>Lihat Semua ({totalOrders})</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <div className="text-center py-10 text-slate-400 text-xs">
            Belum ada tiket retur.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-semibold bg-slate-50/70">
                  <th className="py-2.5 px-3">Nomor RMA</th>
                  <th className="py-2.5 px-3">Resi & Kurir</th>
                  <th className="py-2.5 px-3">Pengirim</th>
                  <th className="py-2.5 px-3">Item / Produk</th>
                  <th className="py-2.5 px-3">Tipe Barang</th>
                  <th className="py-2.5 px-3">Status RMA</th>
                  <th className="py-2.5 px-3">Hasil QC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                {recentOrders.map((order) => {
                  const firstItem = order.returnItems[0];
                  return (
                    <tr
                      key={order.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      {/* RMA Number */}
                      <td className="py-3 px-3 font-mono font-semibold text-[#0A66C2] whitespace-nowrap">
                        {order.rmaNumber}
                      </td>

                      {/* Resi & Kurir */}
                      <td className="py-3 px-3">
                        <div className="font-mono text-slate-800 font-medium">{order.trackingNumber}</div>
                        <div className="text-[11px] text-slate-500">{order.courierName}</div>
                      </td>

                      {/* Pengirim */}
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-800">{order.senderName}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {order.senderContact || '—'}
                        </div>
                      </td>

                      {/* Produk */}
                      <td className="py-3 px-3 max-w-xs">
                        {firstItem ? (
                          <div>
                            <div className="font-medium text-slate-800 truncate" title={firstItem.productName}>
                              {firstItem.productName}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              SKU: {firstItem.sku} • Qty: {firstItem.quantity}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Tidak ada item</span>
                        )}
                      </td>

                      {/* Ownership Type */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        {firstItem ? (
                          <OwnershipBadge
                            type={firstItem.ownershipType as ItemOwnership}
                            merchantName={firstItem.merchantName}
                          />
                        ) : (
                          '—'
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusBadge status={order.status as RmaStatus} />
                      </td>

                      {/* Grade */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <GradeBadge grade={firstItem?.currentGrade as InspectionGrade} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
