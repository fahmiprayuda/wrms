'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PENDING_QC_HREF } from '@/constants/inspection';
import { ArrowLeft, Lock, RotateCcw, Info } from 'lucide-react';
import { TradeTypeBadge, StatusBadge } from '@/components/ui/badge';
import { ReportMissingButton, type MissingReport } from '@/components/inspection/report-missing-button';
import { InspectionGrade } from '@/types/domain';
import {
  ShipmentQcFormCard,
  type QcOptionItem,
  type ReturnOrderWithItems,
} from '@/components/inspection/shipment-qc-form-card';

interface InspectionFormClientViewProps {
  initialOrder: ReturnOrderWithItems;
  qcCategories: QcOptionItem[];
  qcActions: QcOptionItem[];
  focusedShipmentId?: string | null;
  forceNewForm?: boolean;
  /** Alasan terkunci per ID kedatangan; kunci '' untuk data lama tanpa kedatangan. */
  locks: Record<string, string | null>;
  /** Kedatangan yang bisa dilaporkan tidak ditemukan. */
  reports: MissingReport[];
  returnHref: string;
}

function LockableForm({ lock, children }: { lock: string | null | undefined; children: React.ReactNode }) {
  if (!lock) return children;
  return (
    <div className="space-y-2">
      <p role="alert" className="flex items-center gap-2 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
        <Lock className="w-4 h-4 shrink-0" />
        <span><strong>Hasil QC terkunci.</strong> {lock}</span>
      </p>
      <fieldset disabled className="min-w-0 opacity-70">{children}</fieldset>
    </div>
  );
}

export function InspectionFormClientView({
  initialOrder,
  qcCategories,
  qcActions,
  focusedShipmentId,
  forceNewForm = false,
  locks,
  reports,
  returnHref,
}: InspectionFormClientViewProps) {
  const [order, setOrder] = useState<ReturnOrderWithItems>(initialOrder);
  const item = order.returnItems[0];
  const router = useRouter();

  const reportButton = (shipmentId: string | null) => {
    const report = reports.find((r) => r.shipmentId === shipmentId);
    return report && (
      <div className="mb-2 flex justify-end">
        <ReportMissingButton {...report} onReported={() => router.push(PENDING_QC_HREF)} />
      </div>
    );
  };
  const allShipments = order.shipments || [];
  const visibleShipments = focusedShipmentId
    ? allShipments.filter((sh) => sh.id === focusedShipmentId)
    : forceNewForm && allShipments.length > 0
      ? [allShipments[allShipments.length - 1]]
      : allShipments;
  const hasSupplementary = visibleShipments.some((sh) => sh.shipmentType === 'SUPPLEMENTARY');

  const handleFormSaved = (
    _orderId: string,
    itemId: string,
    shipmentId: string | null,
    grade: InspectionGrade,
    physicalCondition: string,
    savedRecord: NonNullable<ReturnOrderWithItems['returnItems'][number]['inspectionRecords']>[number]
  ) => {
    setOrder((prev) => ({
      ...prev,
      status: 'GRADED',
      needsReQc: false,
      reQcReason: null,
      shipments: prev.shipments?.map((sh) =>
        sh.id === shipmentId
          ? { ...sh, inspectionRecords: [savedRecord, ...(sh.inspectionRecords || [])] }
          : sh
      ),
      returnItems: prev.returnItems.map((it) =>
        it.id === itemId
          ? {
              ...it,
              currentGrade: grade,
              conditionNotes: physicalCondition,
              inspectionRecords: [savedRecord, ...(it.inspectionRecords || [])],
            }
          : it
      ),
    }));
  };

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto">
      {/* Top Navigation */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href={returnHref}
            className="p-2 rounded-md bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
            title="Kembali"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">
              Pemeriksaan QC — {order.rmaNumber}
            </h1>
            <p className="text-xs text-slate-500">
              Isi form hasil QC untuk setiap kedatangan fisik paket retur.
            </p>
          </div>
        </div>
      </div>

      {/* Info Produk */}
      <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <TradeTypeBadge type={order.tradeType} merchantName={item.merchantName} />
          <StatusBadge status={order.status} />
          {hasSupplementary && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-300">
              Susulan
            </span>
          )}
          {order.needsReQc && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-100 text-rose-800 border border-rose-300">
              <RotateCcw className="w-3 h-3" />
              Perlu QC Ulang
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs bg-slate-50 p-3.5 rounded-md border border-slate-200">
          <div>
            <span className="text-slate-500 font-medium">Nama Produk :</span>{' '}
            <span className="font-bold text-slate-900">{item.productName}</span>
          </div>
          <div>
            <span className="text-slate-500 font-medium">SKU :</span>{' '}
            <span className="font-mono font-semibold text-slate-800">{item.sku}</span>
          </div>
          <div>
            <span className="text-slate-500 font-medium">Qty :</span>{' '}
            <span className="font-mono font-bold text-slate-900">{item.quantity} pcs</span>
          </div>
          <div>
            <span className="text-slate-500 font-medium">No RMA :</span>{' '}
            <span className="font-mono font-bold text-[#0A66C2]">{order.rmaNumber}</span>
          </div>
          <div>
            <span className="text-slate-500 font-medium">No Order Id-item :</span>{' '}
            <span className="font-mono font-semibold text-slate-800">
              {order.orderItemId || '—'}
            </span>
          </div>
          <div>
            <span className="text-slate-500 font-medium">Alasan Return :</span>{' '}
            <span className="text-slate-800 italic">{order.notes || '—'}</span>
          </div>
        </div>

        {hasSupplementary && (
          <div className="p-3 rounded bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-start gap-2">
            <Info className="w-4 h-4 text-[#0A66C2] shrink-0 mt-0.5" />
            <div>
              <strong>Info Produk Susulan:</strong> RMA ini memiliki kedatangan paket susulan.
              Silakan isi form QC susulan di bawah, dan cek apakah produk utama perlu diturunkan
              dari storage untuk dilakukan QC Ulang.
            </div>
          </div>
        )}

        {order.needsReQc && (
          <div className="p-2.5 rounded bg-rose-50 border border-rose-300 text-xs text-rose-900 flex items-center gap-2">
            <RotateCcw className="w-3.5 h-3.5 text-rose-700 shrink-0" />
            <span>
              <strong>Perlu QC Ulang:</strong>{' '}
              {order.reQcReason || 'RMA ini dijadwalkan untuk QC ulang.'}
            </span>
          </div>
        )}
      </div>

      {/* Form QC Terpisah Per Kedatangan Fisik */}
      <div className="space-y-5">
        {visibleShipments.length > 0 ? (
          visibleShipments.map((sh) => (
            <div key={`${order.id}-${sh.id}`}>
              {reportButton(sh.id)}
              <LockableForm lock={locks[sh.id]}>
                <ShipmentQcFormCard
                  order={order}
                  item={item}
                  shipment={sh}
                  qcCategories={qcCategories}
                  qcActions={qcActions}
                  forceNewForm={forceNewForm}
                  returnHref={returnHref}
                  onSaved={handleFormSaved}
                />
              </LockableForm>
            </div>
          ))
        ) : (
          <>
            {reportButton(null)}
            <LockableForm lock={locks['']}>
              <ShipmentQcFormCard
                order={order}
                item={item}
                shipment={null}
                qcCategories={qcCategories}
                qcActions={qcActions}
                forceNewForm={forceNewForm}
                returnHref={returnHref}
                onSaved={handleFormSaved}
              />
            </LockableForm>
          </>
        )}
      </div>
    </div>
  );
}
