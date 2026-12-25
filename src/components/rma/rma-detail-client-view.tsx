'use client';

import { effectiveWeightKg } from '@/lib/sc-checklist';
import { formatKg } from '@/lib/surat-jalan';
import type { RmaDetailOrder, RmaRejectionCase } from '@/types/views';
import { CUSTODY_EVENT_LABELS, custodyDetail } from '@/lib/investigation';
import { isVoided, QC_RESOLUTION_LABELS } from '@/lib/qc-rejection';
import React, { useState } from 'react';
import { koliLabel } from '@/constants/koli';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ClipboardCheck,
  Clock,
  Eye,
  MapPin,
  Package,
  PackageCheck,
  PackageX,
  Plus,
  RotateCcw,
  Truck,
  X,
} from 'lucide-react';
import {
  StatusBadge,
  TradeTypeBadge,
  GradeBadge,
  DispositionBadge,
} from '@/components/ui/badge';

interface RmaDetailClientViewProps {
  order: RmaDetailOrder;
  auditLogs?: { id: string; action: string; performedAt: string | Date; newState: unknown; performedBy: { name: string } | null }[];
  rejections?: RmaRejectionCase[];
}

function formatDateTime(val?: string | Date | null) {
  if (!val) return '—';
  return new Date(val).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getShipmentLabel(shipmentType?: string, seq?: number) {
  if (!shipmentType || shipmentType === 'MAIN') return 'Main';
  if (shipmentType === 'RETURN_FROM_SC') return `Return from SC #${seq || 2}`;
  if (shipmentType === 'RETURN_FROM_MP') return `Return from MP #${seq || 2}`;
  return `Follow-up #${seq || 2}`;
}

export function RmaDetailClientView({ order, auditLogs = [], rejections = [] }: RmaDetailClientViewProps) {
  const router = useRouter();
  const [selectedQcModal, setSelectedQcModal] = useState<{
    formTitle: string;
    shipmentLabel: string;
    record: RmaDetailOrder['returnItems'][number]['inspectionRecords'][number] | null;
    shipment: RmaDetailOrder['shipments'][number] | null;
  } | null>(null);

  const firstItem = order.returnItems?.[0] || null;
  const allInspectionRecords = firstItem?.inspectionRecords || [];
  const dispositionActions = firstItem?.dispositionActions || [];
  const shipments = order.shipments || [];

  const getRecordForShipment = (shipmentId?: string | null) => {
    if (!shipmentId) return allInspectionRecords[0] || null;
    return (
      allInspectionRecords.find((r) => r.shipmentId === shipmentId) ||
      (shipments.length === 1 ? allInspectionRecords[0] : null)
    );
  };

  // Susun daftar checkpoint secara kronologis tanpa duplikasi
  interface TimelineStep {
    key: string;
    title: string;
    subtitle?: string;
    timestamp: string | Date;
    actorLabel: string;
    actorName: string;
    badge?: React.ReactNode;
    extra?: string;
    icon: React.ReactNode;
    dotColor: string;
  }

  const timelineSteps: TimelineStep[] = [];

  if (shipments.length > 0) {
    shipments.forEach((sh, idx) => {
      const seqLabel = getShipmentLabel(sh.shipmentType, sh.shipmentSeq || idx + 1);
      const rec = getRecordForShipment(sh.id);

      timelineSteps.push({
        key: `wh-${sh.id}`,
        title: `Diterima WH Return (${seqLabel})`,
        timestamp: sh.handoverAt || order.receivedAt,
        actorLabel: 'Diterima oleh',
        actorName: sh.receivedBy?.name || order.receivedBy?.name || '—',
        extra: `${sh.trackingNumber} (${sh.courierName}) • ${koliLabel(sh)}${
          sh.handoverManifest?.manifestNumber
            ? ` • ${sh.handoverManifest.manifestNumber}`
            : ''
        }`,
        icon: <Truck className="w-3.5 h-3.5 text-amber-600" />,
        dotColor: 'border-amber-300 bg-amber-50',
      });

      if (sh.qcHandoverAt) {
        timelineSteps.push({
          key: `qch-${sh.id}`,
          title: `Diserahkan ke QC (${seqLabel})`,
          timestamp: sh.qcHandoverAt,
          actorLabel: 'Diserahkan oleh',
          actorName:
            sh.qcHandoverManifest?.handedOverBy?.name ||
            order.qcHandoverManifest?.handedOverBy?.name ||
            'Admin Inbound',
          extra: sh.qcHandoverManifest?.manifestNumber
            ? `Manifest: ${sh.qcHandoverManifest.manifestNumber}`
            : undefined,
          icon: <Package className="w-3.5 h-3.5 text-blue-600" />,
          dotColor: 'border-blue-300 bg-blue-50',
        });
      }

      if (sh.qcReceivedAt) {
        timelineSteps.push({
          key: `qcr-${sh.id}`,
          title: `Divalidasi Masuk QC (${seqLabel})`,
          timestamp: sh.qcReceivedAt,
          actorLabel: 'Diterima oleh',
          actorName: sh.qcReceivedBy?.name || order.qcReceivedBy?.name || 'Petugas QC',
          icon: <PackageCheck className="w-3.5 h-3.5 text-[#0A66C2]" />,
          dotColor: 'border-sky-300 bg-sky-50',
        });
      }

      if (rec) {
        timelineSteps.push({
          key: `qc-${rec.id}`,
          title: `Selesai Pemeriksaan QC (${seqLabel})`,
          timestamp: rec.inspectedAt,
          actorLabel: 'Eksekutor QC',
          actorName: rec.inspector?.name || 'Petugas QC',
          badge: rec.qcCategoryLabel ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-semibold text-[#0A66C2]">
              {rec.qcCategoryLabel}
              {rec.qcActionLabel ? ` → ${rec.qcActionLabel}` : ''}
            </span>
          ) : (
            <GradeBadge grade={rec.grade} />
          ),
          icon: <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600" />,
          dotColor: 'border-emerald-300 bg-emerald-50',
        });
      }

      if (sh.warehouseHandoverAt) {
        timelineSteps.push({
          key: `sc-handover-${sh.id}`,
          title: `Diserahkan ke Stock Control (${seqLabel})`,
          timestamp: sh.warehouseHandoverAt,
          actorLabel: 'Diserahkan QC / Penerima SC',
          actorName: `${sh.warehouseHandoverBy?.name || 'QC'} → ${
            sh.warehouseHandoverManifest?.receivedByScName || 'Stock Control'
          }`,
          extra: `${
            `Berat: ${formatKg(effectiveWeightKg(sh))}`
          }${
            sh.warehouseHandoverManifest?.manifestNumber
              ? ` • ${sh.warehouseHandoverManifest.manifestNumber}`
              : ''
          }`,
          icon: <Package className="w-3.5 h-3.5 text-indigo-600" />,
          dotColor: 'border-indigo-300 bg-indigo-50',
        });
      }

      if (sh.warehouseReceivedAt) {
        timelineSteps.push({
          key: `sc-recv-${sh.id}`,
          title: `Diterima Stock Control (${seqLabel})`,
          timestamp: sh.warehouseReceivedAt,
          actorLabel: 'Diterima oleh',
          actorName: sh.warehouseReceivedBy?.name || 'Stock Control',
          icon: <PackageCheck className="w-3.5 h-3.5 text-emerald-600" />,
          dotColor: 'border-emerald-300 bg-emerald-50',
        });
      }
    });
  } else if (!rejections.some((r) => r.returnOrderId === order.id)) {
    // Data lama tanpa baris kedatangan. RMA yang kedatangannya dibatalkan ditampilkan dari kasusnya.
    timelineSteps.push({
      key: `wh-${order.id}`,
      title: 'Diterima WH Return',
      timestamp: order.handoverAt || order.receivedAt,
      actorLabel: 'Diterima oleh',
      actorName: order.receivedBy?.name || '—',
      extra: `${order.trackingNumber} (${order.courierName}) • ${koliLabel(order)}${
        order.handoverManifest?.manifestNumber
          ? ` • ${order.handoverManifest.manifestNumber}`
          : ''
      }`,
      icon: <Truck className="w-3.5 h-3.5 text-amber-600" />,
      dotColor: 'border-amber-300 bg-amber-50',
    });

    if (order.qcHandoverAt) {
      timelineSteps.push({
        key: `qch-${order.id}`,
        title: 'Diserahkan ke QC',
        timestamp: order.qcHandoverAt,
        actorLabel: 'Diserahkan oleh',
        actorName: order.qcHandoverManifest?.handedOverBy?.name || 'Admin Inbound',
        extra: order.qcHandoverManifest?.manifestNumber
          ? `Manifest: ${order.qcHandoverManifest.manifestNumber}`
          : undefined,
        icon: <Package className="w-3.5 h-3.5 text-blue-600" />,
        dotColor: 'border-blue-300 bg-blue-50',
      });
    }

    if (order.qcReceivedAt) {
      timelineSteps.push({
        key: `qcr-${order.id}`,
        title: 'Divalidasi Masuk QC',
        timestamp: order.qcReceivedAt,
        actorLabel: 'Diterima oleh',
        actorName: order.qcReceivedBy?.name || 'Petugas QC',
        icon: <PackageCheck className="w-3.5 h-3.5 text-[#0A66C2]" />,
        dotColor: 'border-sky-300 bg-sky-50',
      });
    }

    if (allInspectionRecords[0]) {
      const rec = allInspectionRecords[0];
      timelineSteps.push({
        key: `qc-${rec.id}`,
        title: 'Selesai Pemeriksaan QC',
        timestamp: rec.inspectedAt,
        actorLabel: 'Eksekutor QC',
        actorName: rec.inspector?.name || 'Petugas QC',
        badge: rec.qcCategoryLabel ? (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-semibold text-[#0A66C2]">
            {rec.qcCategoryLabel}
            {rec.qcActionLabel ? ` → ${rec.qcActionLabel}` : ''}
          </span>
        ) : (
          <GradeBadge grade={rec.grade} />
        ),
        icon: <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600" />,
        dotColor: 'border-emerald-300 bg-emerald-50',
      });
    }
  }

  for (const r of rejections) {
    const step = { icon: <PackageX className="w-3.5 h-3.5 text-rose-600" />, dotColor: 'border-rose-300 bg-rose-50' };
    if (r.returnOrderId !== order.id) {
      timelineSteps.push({
        ...step,
        key: `misinput-${r.id}`,
        title: `Sebelumnya salah diinput sebagai ${r.returnOrder.rmaNumber}`,
        timestamp: r.arrivedAt,
        actorLabel: 'Diinput oleh',
        actorName: r.inputBy.name,
      });
      continue;
    }
    if (r.status === 'SOLVED' && !r.shipmentId && r.resolution !== 'FOUND') {
      timelineSteps.push({
        ...step,
        key: `removed-${r.id}`,
        title: isVoided(r.resolution) ? 'Diterima WH Return (dibatalkan)' : 'Diterima WH Return',
        timestamp: r.arrivedAt,
        actorLabel: 'Diinput oleh',
        actorName: r.inputBy.name,
        extra: `${r.trackingNumber} (${r.courierName})`,
      });
    }
    timelineSteps.push({
      ...step,
      key: `rejected-${r.id}`,
      title: 'Ditolak QC saat serah terima',
      timestamp: r.rejectedAt,
      actorLabel: 'Ditolak oleh',
      actorName: r.rejectedBy.name,
      extra: `${r.qcManifest.manifestNumber} • ${r.reason}`,
    });
    if (r.resolution && r.resolvedAt) {
      timelineSteps.push({
        ...step,
        key: `solved-${r.id}`,
        title: `Kasus Ditolak QC selesai: ${QC_RESOLUTION_LABELS[r.resolution]}`,
        timestamp: r.resolvedAt,
        actorLabel: 'Diselesaikan oleh',
        actorName: r.resolvedBy?.name || '—',
        extra: [r.correctRmaNumber && `Seharusnya ${r.correctRmaNumber}`, r.bacNumber && `BAC ${r.bacNumber}`, r.resolutionNotes]
          .filter(Boolean)
          .join(' • ') || undefined,
      });
    }
  }

  for (const log of auditLogs.filter((l) => l.action === 'ITEM_DATA_COMPLETED')) {
    timelineSteps.push({
      key: `item-data-${log.id}`,
      title: 'Data Barang Dilengkapi QC',
      timestamp: log.performedAt,
      actorLabel: 'Dilengkapi oleh',
      actorName: log.performedBy?.name || 'Petugas QC',
      icon: <ClipboardCheck className="w-3.5 h-3.5 text-[#0A66C2]" />,
      dotColor: 'border-sky-300 bg-sky-50',
    });
  }

  for (const log of auditLogs.filter((l) => l.action.startsWith('INVESTIGATION_'))) {
    timelineSteps.push({
      key: `investigation-${log.id}`,
      title: CUSTODY_EVENT_LABELS[log.action] ?? log.action,
      timestamp: log.performedAt,
      actorLabel: 'Oleh',
      actorName: log.performedBy?.name || '—',
      extra: custodyDetail(log.action, log.newState) ?? undefined,
      icon: <PackageX className="w-3.5 h-3.5 text-rose-600" />,
      dotColor: 'border-rose-300 bg-rose-50',
    });
  }

  for (const disp of dispositionActions) {
    timelineSteps.push({
      key: `disp-${disp.id}`,
      title: 'Disposisi / Putaway Gudang',
      timestamp: disp.executedAt,
      actorLabel: 'Dieksekusi oleh',
      actorName: disp.performedBy?.name || 'Tim Gudang',
      badge: <DispositionBadge action={disp.actionType} />,
      extra: disp.destinationBin?.code ? `Bin Tujuan: ${disp.destinationBin.code}` : undefined,
      icon: <MapPin className="w-3.5 h-3.5 text-purple-600" />,
      dotColor: 'border-purple-300 bg-purple-50',
    });
  }

  // Urutkan timeline dari yang paling baru (up-to-date di paling atas)
  const orderedTimelineSteps = [...timelineSteps]
    .map((step, index) => ({ step, index }))
    .sort((a, b) => {
      const timeDiff =
        new Date(b.step.timestamp).getTime() - new Date(a.step.timestamp).getTime();
      return timeDiff !== 0 ? timeDiff : b.index - a.index;
    })
    .map((entry) => entry.step);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() =>
              window.history.length > 1 ? router.back() : router.push('/inbound')
            }
            className="p-2 rounded border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
            title="Kembali ke halaman sebelumnya"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold font-mono text-slate-900">
                {order.rmaNumber}
              </h1>
              <StatusBadge status={order.status} />
              <TradeTypeBadge type={order.tradeType} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              RMA summary &amp; item movement timeline.
            </p>
          </div>
        </div>
      </div>

      {/* Alert QC Ulang jika aktif */}
      {order.needsReQc && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-800">
          <RotateCcw className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Re-QC Required: </span>
            <span>{order.reQcReason || 'Flagged for re-inspection.'}</span>
          </div>
        </div>
      )}

      {/* Layout 2 Kolom Simpel: Kiri = Info RMA & Form QC | Kanan = Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* KOLOM KIRI: INFO UTAMA RMA */}
        <div className="lg:col-span-5 bg-white rounded-lg border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
            <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              RMA Summary
            </h2>
          </div>

          <dl className="divide-y divide-slate-100 text-xs">
            <div className="px-4 py-2.5 grid grid-cols-3 gap-2">
              <dt className="text-slate-500">RMA No.</dt>
              <dd className="col-span-2 font-mono font-bold text-slate-900">
                {order.rmaNumber}
              </dd>
            </div>
            <div className="px-4 py-2.5 grid grid-cols-3 gap-2">
              <dt className="text-slate-500">Order No.</dt>
              <dd className="col-span-2 font-mono text-slate-800">
                {order.orderItemId || '—'}
              </dd>
            </div>
            <div className="px-4 py-2.5 grid grid-cols-3 gap-2">
              <dt className="text-slate-500">Product Name</dt>
              <dd className="col-span-2 font-medium text-slate-900">
                {firstItem?.productName || '—'}
              </dd>
            </div>
            <div className="px-4 py-2.5 grid grid-cols-3 gap-2">
              <dt className="text-slate-500">Quantity</dt>
              <dd className="col-span-2 font-mono font-semibold text-slate-800">
                {firstItem?.quantity ?? '—'} pcs
              </dd>
            </div>
            <div className="px-4 py-2.5 grid grid-cols-3 gap-2">
              <dt className="text-slate-500">SKU</dt>
              <dd className="col-span-2 font-mono text-slate-800">
                {firstItem?.sku || '—'}
              </dd>
            </div>
            <div className="px-4 py-2.5 grid grid-cols-3 gap-2">
              <dt className="text-slate-500">Type</dt>
              <dd className="col-span-2">
                <TradeTypeBadge type={order.tradeType} />
              </dd>
            </div>
            <div className="px-4 py-2.5 grid grid-cols-3 gap-2">
              <dt className="text-slate-500">Return Reason</dt>
              <dd className="col-span-2 text-slate-700">
                {order.notes || '—'}
              </dd>
            </div>
            <div className="px-4 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 font-medium">QC Result Forms</dt>
                <Link
                  href={`/inspection/${encodeURIComponent(order.rmaNumber)}?newForm=1`}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0A66C2] text-white text-[11px] font-semibold hover:bg-[#084e96] transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  <span>QC Form</span>
                </Link>
              </div>
              <dd className="space-y-1.5">
                {(() => {
                  // Gabungkan semua InspectionRecord (urut kronologis lama -> baru) + shipment yang belum di-QC
                  const chronologicalRecords = [...allInspectionRecords].sort(
                    (a, b) =>
                      new Date(a.inspectedAt).getTime() - new Date(b.inspectedAt).getTime()
                  );

                  const recordEntries = chronologicalRecords.map((rec, idx) => {
                    const matchedShipment = shipments.find((s) => s.id === rec.shipmentId) || null;
                    const label = matchedShipment
                      ? getShipmentLabel(matchedShipment.shipmentType, matchedShipment.shipmentSeq)
                      : shipments.length <= 1
                        ? 'Utama'
                        : 'QC Ulang';
                    return {
                      key: `rec-${rec.id}`,
                      formTitle: `Form QC ${idx + 1}`,
                      shipmentLabel: label,
                      record: rec,
                      shipment: matchedShipment,
                    };
                  });

                  const uninspectedShipments = shipments
                    .filter((sh) => !getRecordForShipment(sh.id))
                    .map((sh, idx) => ({
                      key: `pending-${sh.id}`,
                      formTitle: `Form QC ${recordEntries.length + idx + 1}`,
                      shipmentLabel: getShipmentLabel(sh.shipmentType, sh.shipmentSeq),
                      record: null,
                      shipment: sh,
                    }));

                  const entries =
                    recordEntries.length > 0 || uninspectedShipments.length > 0
                      ? [...recordEntries, ...uninspectedShipments]
                      : [
                          {
                            key: 'pending-legacy',
                            formTitle: 'Form QC 1',
                            shipmentLabel: 'Utama',
                            record: null,
                            shipment: null,
                          },
                        ];

                  return entries.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      onClick={() =>
                        setSelectedQcModal({
                          formTitle: entry.formTitle,
                          shipmentLabel: entry.shipmentLabel,
                          record: entry.record,
                          shipment: entry.shipment,
                        })
                      }
                      className="w-full text-left flex items-center justify-between gap-2 p-2 rounded border border-slate-200 hover:border-[#0A66C2] hover:bg-blue-50/40 transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                        <span className="text-[#0A66C2] font-semibold">
                          {entry.formTitle}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          ({entry.shipmentLabel})
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        {entry.record ? (
                          entry.record.qcCategoryLabel ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                              {entry.record.qcCategoryLabel}
                            </span>
                          ) : (
                            <GradeBadge grade={entry.record.grade} />
                          )
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] text-slate-500">
                            Belum di-QC
                          </span>
                        )}
                        <Eye className="w-3.5 h-3.5 text-slate-400" />
                      </span>
                    </button>
                  ));
                })()}
              </dd>
            </div>
          </dl>
        </div>

        {/* KOLOM KANAN: TIMELINE CHECKPOINT */}
        <div className="lg:col-span-7 bg-white rounded-lg border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#0A66C2]" />
              Item Movement Timeline
            </h2>
            <span className="text-[11px] font-mono text-slate-500">
              {timelineSteps.length} checkpoints
            </span>
          </div>

          <div className="p-5">
            {orderedTimelineSteps.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                Belum ada aktivitas tercatat.
              </p>
            ) : (
              <div className="relative pl-6 space-y-5 before:content-[''] before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
                {orderedTimelineSteps.map((step) => (
                  <div key={step.key} className="relative">
                    <div
                      className={`absolute -left-6 top-0.5 w-6 h-6 rounded-full border flex items-center justify-center ${step.dotColor}`}
                    >
                      {step.icon}
                    </div>

                    <div className="p-3 rounded-md border border-slate-200 bg-slate-50/40 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {step.title}
                        </span>
                        {step.badge}
                      </div>

                      <div className="text-[11px] text-slate-600 grid grid-cols-1 sm:grid-cols-2 gap-1">
                        <div>
                          <span className="text-slate-400">Tanggal &amp; Jam: </span>
                          <span className="font-mono text-slate-700">
                            {formatDateTime(step.timestamp)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">{step.actorLabel}: </span>
                          <span className="font-semibold text-slate-800">
                            {step.actorName}
                          </span>
                        </div>
                      </div>

                      {step.extra && (
                        <div className="text-[11px] font-mono text-slate-500 pt-0.5">
                          {step.extra}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal Tampilan Read-Only Hasil QC */}
      {selectedQcModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg bg-white border border-slate-200 shadow-xl">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#0A66C2]" />
                <h3 className="text-sm font-bold text-slate-900">
                  QC Result — {selectedQcModal.formTitle} ({selectedQcModal.shipmentLabel})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedQcModal(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Info Produk Ringkas */}
              <dl className="rounded-md bg-slate-50 border border-slate-200 divide-y divide-slate-200/70 text-xs">
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">RMA No.</dt>
                  <dd className="col-span-2 font-mono font-bold text-slate-900">
                    {order.rmaNumber}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Order No.</dt>
                  <dd className="col-span-2 font-mono text-slate-800">
                    {order.orderItemId || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Product Name</dt>
                  <dd className="col-span-2 font-semibold text-slate-900">
                    {firstItem?.productName || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Quantity</dt>
                  <dd className="col-span-2 font-mono font-semibold text-slate-800">
                    {firstItem?.quantity ?? '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">SKU</dt>
                  <dd className="col-span-2 font-mono text-slate-800">
                    {firstItem?.sku || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Return Reason</dt>
                  <dd className="col-span-2 text-slate-700">
                    {order.notes || '—'}
                  </dd>
                </div>
              </dl>

              {!selectedQcModal.record ? (
                <div className="p-6 text-center rounded-md border border-dashed border-slate-300 text-slate-500">
                  This arrival has not been inspected by QC yet.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-md border border-slate-200 bg-blue-50/40">
                      <span className="text-[10px] uppercase font-semibold text-slate-500 block mb-1">
                        QC Result Category (Storage Group)
                      </span>
                      <span className="text-sm font-bold text-[#0A66C2]">
                        {selectedQcModal.record.qcCategoryLabel ||
                          selectedQcModal.record.grade ||
                          '—'}
                      </span>
                    </div>
                    <div className="p-3 rounded-md border border-slate-200 bg-emerald-50/40">
                      <span className="text-[10px] uppercase font-semibold text-slate-500 block mb-1">
                        Follow-up Action
                      </span>
                      <span className="text-sm font-bold text-emerald-700">
                        {selectedQcModal.record.qcActionLabel || '—'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-2.5 rounded border border-slate-200">
                      <span className="text-[10px] uppercase text-slate-500 block">
                        Seal Condition
                      </span>
                      <span className="font-semibold text-slate-800">
                        {selectedQcModal.record.sealIntact ? 'Seal Intact' : 'Seal Broken / Open'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded border border-slate-200">
                      <span className="text-[10px] uppercase text-slate-500 block">
                        Item Match
                      </span>
                      <span className="font-semibold text-slate-800">
                        {selectedQcModal.record.matchesDescription
                          ? 'Matches Description'
                          : 'Does Not Match'}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                      Physical Inspection Description
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {selectedQcModal.record.physicalCondition || '—'}
                    </p>
                  </div>

                  {selectedQcModal.record.notes && (
                    <div className="p-3 rounded border border-slate-200 space-y-1">
                      <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                        Additional QC Notes
                      </span>
                      <p className="text-slate-700 whitespace-pre-wrap">
                        {selectedQcModal.record.notes}
                      </p>
                    </div>
                  )}

                  {Array.isArray(selectedQcModal.record.photoUrls) &&
                    selectedQcModal.record.photoUrls.length > 0 && (
                      <div className="space-y-2">
                        <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                          QC Photos ({selectedQcModal.record.photoUrls.length})
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {selectedQcModal.record.photoUrls.map((url: string, i: number) => (
                            <a
                              key={i}
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block rounded border border-slate-200 overflow-hidden hover:border-[#0A66C2]"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element -- foto QC lokal */}
                              <img
                                src={url}
                                alt={`Foto QC ${i + 1}`}
                                className="w-full h-28 object-cover"
                              />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                  <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      Inspected by:{' '}
                      <strong className="text-slate-800">
                        {selectedQcModal.record.inspector?.name || 'QC Inspector'}
                      </strong>
                    </span>
                    <span className="font-mono">
                      {formatDateTime(selectedQcModal.record.inspectedAt)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
