'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { TradeTypeBadge, StatusBadge } from '@/components/ui/badge';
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
}

export function InspectionFormClientView({
  initialOrder,
  qcCategories,
  qcActions,
}: InspectionFormClientViewProps) {
  const [order, setOrder] = useState<ReturnOrderWithItems>(initialOrder);
  const item = order.returnItems?.[0];

  const handleFormSaved = (
    _orderId: string,
    itemId: string,
    shipmentId: string | null,
    grade: InspectionGrade,
    physicalCondition: string,
    savedRecord: any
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

  if (!item) {
    return (
      <div className="max-w-4xl mx-auto p-6 bg-white rounded-lg border border-slate-200 text-center space-y-3">
        <div className="text-sm font-bold text-slate-900">
          RMA {order.rmaNumber} belum memiliki rincian SKU barang.
        </div>
        <Link
          href="/inspection"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A66C2] hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Antrean QC</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto">
      {/* Top Navigation */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/inspection"
            className="p-2 rounded-md bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
            title="Kembali ke Antrean QC"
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
          {order.needsReQc && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-300">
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

        {order.needsReQc && (
          <div className="p-2.5 rounded bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-center gap-2">
            <RotateCcw className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>
              <strong>Perlu QC Ulang:</strong>{' '}
              {order.reQcReason || 'Terdapat kedatangan fisik susulan untuk RMA ini.'}
            </span>
          </div>
        )}
      </div>

      {/* Form QC Terpisah Per Kedatangan Fisik */}
      <div className="space-y-5">
        {order.shipments && order.shipments.length > 0 ? (
          order.shipments.map((sh) => (
            <ShipmentQcFormCard
              key={`${order.id}-${sh.id}`}
              order={order}
              item={item}
              shipment={sh}
              qcCategories={qcCategories}
              qcActions={qcActions}
              onSaved={handleFormSaved}
            />
          ))
        ) : (
          <ShipmentQcFormCard
            key={`${order.id}-legacy`}
            order={order}
            item={item}
            shipment={null}
            qcCategories={qcCategories}
            qcActions={qcActions}
            onSaved={handleFormSaved}
          />
        )}
      </div>
    </div>
  );
}
