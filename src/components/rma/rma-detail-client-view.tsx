'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Package,
  Truck,
  Clock,
  MapPin,
  RotateCcw,
  CheckCircle2,
  ClipboardCheck,
  History,
  FileText,
} from 'lucide-react';
import {
  StatusBadge,
  TradeTypeBadge,
  GradeBadge,
  DispositionBadge,
} from '@/components/ui/badge';

interface RmaDetailClientViewProps {
  order: any;
  auditLogs: any[];
}

const ACTION_LABELS: Record<string, string> = {
  INBOUND_REGISTERED: 'Registrasi Inbound',
  HANDOVER_TO_QC: 'Diserahkan ke Tim QC',
  SUPPLEMENTARY_SHIPMENT_RECEIVED: 'Kedatangan Paket Susulan / Hub',
  QC_INSPECTION_COMPLETED: 'Inspeksi QC Selesai',
  QC_REINSPECTION_COMPLETED: 'QC Ulang (Re-QC) Selesai',
  STATUS_TRANSITION: 'Perubahan Status RMA',
  DISPOSITION_EXECUTED: 'Eksekusi Disposisi Gudang',
};

function renderHumanReadableDetails(log: any) {
  const data = (log.newState || {}) as Record<string, any>;
  const prev = (log.previousState || {}) as Record<string, any>;

  if (
    log.action === 'QC_INSPECTION_COMPLETED' ||
    log.action === 'QC_REINSPECTION_COMPLETED'
  ) {
    const rec = data.dispositionRecommendation;
    return (
      <div className="mt-1.5 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {data.qcCategoryLabel && (
            <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-semibold text-[#0A66C2]">
              Kategori: {data.qcCategoryLabel}
            </span>
          )}
          {data.qcActionLabel && (
            <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800">
              Action: {data.qcActionLabel}
            </span>
          )}
          {!data.qcCategoryLabel && data.grade && <GradeBadge grade={data.grade} />}
          {rec?.actionType && <DispositionBadge action={rec.actionType} />}
          {rec?.targetBinType && (
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-700">
              Area Bin: {rec.targetBinType}
            </span>
          )}
          {rec?.requiresMerchantNotification && (
            <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-medium text-amber-800">
              Perlu Notifikasi Seller
            </span>
          )}
        </div>
        {rec?.notes && (
          <p className="text-[11px] text-slate-600 italic bg-white px-2.5 py-1.5 rounded border border-slate-200">
            &ldquo;{rec.notes}&rdquo;
          </p>
        )}
      </div>
    );
  }

  if (log.action === 'HANDOVER_TO_QC') {
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
        {data.qcManifestNumber && (
          <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 font-mono font-semibold text-[#0A66C2]">
            Surat Jalan: {data.qcManifestNumber}
          </span>
        )}
        {data.shipmentSeq && (
          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono">
            Kedatangan #{data.shipmentSeq}{' '}
            {data.shipmentType === 'SUPPLEMENTARY' ? '(Susulan)' : ''}
          </span>
        )}
        {data.status && <StatusBadge status={data.status} />}
      </div>
    );
  }

  if (log.action === 'SUPPLEMENTARY_SHIPMENT_RECEIVED') {
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
        {data.manifestNumber && (
          <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 font-mono font-semibold text-[#0A66C2]">
            Manifest: {data.manifestNumber}
          </span>
        )}
        {data.shipmentSeq && (
          <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 font-mono font-semibold text-amber-800">
            Kedatangan #{data.shipmentSeq}
          </span>
        )}
        {data.trackingNumber && (
          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono">
            Resi: {data.trackingNumber}
          </span>
        )}
        {data.koliCount && (
          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono">
            {data.koliCount} Koli
          </span>
        )}
      </div>
    );
  }

  if (log.action === 'STATUS_TRANSITION') {
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
        {prev.status && <StatusBadge status={prev.status} />}
        <span className="text-slate-400 font-bold">➔</span>
        {data.status && <StatusBadge status={data.status} />}
      </div>
    );
  }

  if (log.action === 'INBOUND_REGISTERED') {
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
        {data.trackingNumber && (
          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono">
            Resi: {data.trackingNumber}
          </span>
        )}
        {data.itemSku && (
          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono">
            SKU: {data.itemSku} ({data.quantity || 1} pcs)
          </span>
        )}
      </div>
    );
  }

  if (log.action === 'DISPOSITION_EXECUTED') {
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
        {data.actionType && <DispositionBadge action={data.actionType} />}
        {data.destinationBinCode && (
          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono">
            Bin Tujuan: {data.destinationBinCode}
          </span>
        )}
        {data.notes && <span className="text-slate-600 italic">&ldquo;{data.notes}&rdquo;</span>}
      </div>
    );
  }

  const entries = Object.entries(data).filter(
    ([, val]) => val !== null && val !== undefined && typeof val !== 'object'
  );
  if (entries.length === 0) return null;

  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {entries.map(([key, val]) => (
        <span
          key={key}
          className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-700"
        >
          <span className="text-slate-400">{key}:</span>{' '}
          <span className="font-medium">{String(val)}</span>
        </span>
      ))}
    </div>
  );
}

export function RmaDetailClientView({ order, auditLogs }: RmaDetailClientViewProps) {
  const firstItem = order.returnItems?.[0];
  const currentBin = firstItem?.currentBin;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/inbound"
            className="p-2 rounded-md bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
            title="Kembali"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-bold font-mono text-slate-900">{order.rmaNumber}</h1>
              <StatusBadge status={order.status} />
              <TradeTypeBadge type={order.tradeType} merchantName={firstItem?.merchantName} />
              {order.needsReQc && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                  <RotateCcw className="w-3 h-3" />
                  Perlu QC Ulang
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Riwayat posisi barang, kedatangan fisik, dan jejak audit keluar-masuk gudang WRMS.
            </p>
          </div>
        </div>
      </div>

      {/* Alert QC Ulang jika aktif */}
      {order.needsReQc && (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-start gap-2.5">
          <RotateCcw className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-amber-900">Perhatian: RMA Ini Memerlukan QC Ulang</div>
            <div className="text-amber-800 mt-0.5">
              {order.reQcReason || 'Terdapat kedatangan fisik susulan untuk RMA ini.'}
            </div>
          </div>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-2">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#0A66C2]" />
            Posisi & Bin Saat Ini
          </div>
          <div className="text-sm font-bold text-slate-900">
            {currentBin ? `${currentBin.code} — ${currentBin.label}` : 'Belum dialokasikan ke Bin'}
          </div>
          <div className="text-xs text-slate-500 font-mono">
            AWB Utama: {order.trackingNumber} ({order.courierName})
          </div>
        </div>

        <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-2">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5 text-[#0A66C2]" />
            Checkpoint Waktu Utama
          </div>
          <div className="text-xs space-y-1 text-slate-700">
            <div className="flex justify-between">
              <span className="text-slate-500">Kurir → Inbound:</span>
              <span className="font-mono font-semibold">
                {order.handoverAt
                  ? new Date(order.handoverAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Inbound → QC:</span>
              <span className="font-mono font-semibold">
                {order.qcHandoverAt
                  ? new Date(order.qcHandoverAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })
                  : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-2">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5 text-[#0A66C2]" />
            Customer & Total Kedatangan
          </div>
          <div className="text-sm font-bold text-slate-900">{order.senderName}</div>
          <div className="text-xs text-slate-500">
            Total kedatangan fisik:{' '}
            <span className="font-mono font-bold text-[#0A66C2]">
              {order.shipments?.length || (order.isHandoverComplete ? 1 : 0)}x
            </span>
          </div>
        </div>
      </div>

      {/* Daftar Item / SKU (Anti Double Stock) */}
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
        <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
          <ClipboardCheck className="w-4 h-4 text-[#0A66C2]" />
          Rincian Barang & Status QC / Disposisi
        </h2>
        <div className="border border-slate-200 rounded-md overflow-hidden">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <th className="py-2.5 px-3">SKU & Produk</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3">Grade QC Terakhir</th>
                <th className="py-2.5 px-3">Disposisi Terakhir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {order.returnItems?.length > 0 ? (
                order.returnItems.map((item: any) => {
                  const latestDisposition = item.dispositionActions?.[0];
                  return (
                    <tr key={item.id}>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{item.productName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{item.sku}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold">
                        {item.quantity} pcs
                      </td>
                      <td className="py-2.5 px-3">
                        <GradeBadge grade={item.currentGrade} />
                      </td>
                      <td className="py-2.5 px-3">
                        {latestDisposition ? (
                          <DispositionBadge action={latestDisposition.actionType} />
                        ) : (
                          <span className="text-slate-400">Belum didisposisi</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-400">
                    Belum ada rincian SKU tercatat (paket titipan non-master).
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Riwayat Kedatangan Fisik (ReturnShipment) */}
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
        <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
          <FileText className="w-4 h-4 text-[#0A66C2]" />
          Riwayat Kedatangan Fisik Paket ({order.shipments?.length || 0} Kedatangan)
        </h2>
        <div className="border border-slate-200 rounded-md overflow-hidden">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <th className="py-2.5 px-3">Kedatangan</th>
                <th className="py-2.5 px-3">Tipe</th>
                <th className="py-2.5 px-3">No. Resi (AWB) & Kurir</th>
                <th className="py-2.5 px-3">Koli</th>
                <th className="py-2.5 px-3">Manifest Kurir / QC</th>
                <th className="py-2.5 px-3">Waktu Diterima</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {order.shipments && order.shipments.length > 0 ? (
                order.shipments.map((sh: any) => (
                  <tr key={sh.id}>
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-900">
                      #{sh.shipmentSeq}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                          sh.shipmentType === 'SUPPLEMENTARY'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : sh.shipmentType === 'RETURN_FROM_SC'
                              ? 'bg-purple-50 text-purple-800 border-purple-200'
                              : 'bg-blue-50 text-[#0A66C2] border-blue-200'
                        }`}
                      >
                        {sh.shipmentType}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-semibold text-slate-800">{sh.trackingNumber}</div>
                      <div className="text-[11px] text-slate-500">{sh.courierName}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold">{sh.koliCount} Koli</td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 space-y-0.5">
                      <div>Kurir: {sh.handoverManifest?.manifestNumber || '—'}</div>
                      <div>QC: {sh.qcHandoverManifest?.manifestNumber || '—'}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                      {new Date(sh.handoverAt).toLocaleString('id-ID', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    {order.isHandoverComplete
                      ? `Diterima sebelum pencatatan multi-shipment (${order.handoverManifest?.manifestNumber || '—'})`
                      : 'Belum ada kedatangan fisik yang tercatat.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Timeline Jejak Audit & Pergerakan Barang */}
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
        <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
          <History className="w-4 h-4 text-[#0A66C2]" />
          Timeline Pergerakan & Audit Trail ({auditLogs.length} Aktivitas)
        </h2>

        {auditLogs.length === 0 ? (
          <div className="text-xs text-slate-400 py-6 text-center">
            Belum ada log aktivitas tercatat.
          </div>
        ) : (
          <div className="relative pl-5 border-l-2 border-slate-200 space-y-4">
            {auditLogs.map((log) => (
              <div key={log.id} className="relative">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0A66C2] ring-4 ring-white absolute -left-[27px] top-1" />
                <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      {ACTION_LABELS[log.action] || log.action}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {new Date(log.performedAt).toLocaleString('id-ID', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Oleh: <span className="font-semibold text-slate-800">{log.performedBy?.name || 'System'}</span>{' '}
                    <span className="font-mono text-[10px] text-slate-400">({log.performedBy?.role || '—'})</span>
                  </div>
                  {log.newState && renderHumanReadableDetails(log)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
