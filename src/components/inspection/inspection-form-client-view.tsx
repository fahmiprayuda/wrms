'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PENDING_QC_HREF } from '@/constants/inspection';
import { ArrowLeft, Lock, RotateCcw } from 'lucide-react';
import { arrivalsOnly, isReQcRound, itemOfForm, recordOfForm } from '@/lib/qc-form-name';
import type { ReQcTarget } from '@/lib/re-qc-request';
import type { StorageClaim } from '@/lib/same-storage';
import { ReportMissingButton, type MissingReport } from '@/components/inspection/report-missing-button';
import {
  ShipmentQcFormCard,
  type QcOptionItem,
  type ReturnOrderWithItems,
} from '@/components/inspection/shipment-qc-form-card';

interface InspectionFormClientViewProps {
  order: ReturnOrderWithItems;
  qcCategories: QcOptionItem[];
  qcActions: QcOptionItem[];
  focusedShipmentId?: string | null;
  forceNewForm?: boolean;
  /** Form dibuka kosong walaupun sudah ada hasil sebelumnya. */
  startBlank?: boolean;
  /** Alasan terkunci per ID kedatangan; kunci '' untuk data lama tanpa kedatangan. */
  locks: Record<string, string | null>;
  /** Kedatangan yang bisa dilaporkan tidak ditemukan. */
  reports: MissingReport[];
  /** Barang lain dari RMA ini yang bisa diminta turun, per ID kedatangan yang formnya belum diisi. */
  reQcTargets: Record<string, ReQcTarget[]>;
  /** Jenis storage yang sudah dipakai barang-barang RMA ini. */
  storageClaims: StorageClaim[];
  returnHref: string;
  userId: string;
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
  order,
  qcCategories,
  qcActions,
  focusedShipmentId,
  forceNewForm = false,
  startBlank = false,
  locks,
  reports,
  reQcTargets,
  storageClaims,
  returnHref,
  userId,
}: InspectionFormClientViewProps) {
  const router = useRouter();

  const reportButton = (shipmentId: string | null) => {
    const report = reports.find((r) => r.shipmentId === shipmentId);
    return report && (
      <ReportMissingButton {...report} onReported={() => router.push(PENDING_QC_HREF)} />
    );
  };
  const allShipments = order.shipments || [];
  // Form baru saat QC ulang berjalan adalah form QC ulangnya, bukan kedatangan yang sudah terkunci.
  const openReQc = allShipments.find((sh) => isReQcRound(sh) && !recordOfForm(itemOfForm(order.returnItems, sh), sh));
  const visibleShipments = focusedShipmentId
    ? allShipments.filter((sh) => sh.id === focusedShipmentId)
    : forceNewForm && allShipments.length > 0
      ? openReQc ? [openReQc] : arrivalsOnly(allShipments).slice(-1)
      : allShipments;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Top Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href={returnHref}
            className="p-2 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
            title="Kembali"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <h1 className="text-sm font-semibold text-slate-700">Pemeriksaan QC — {order.rmaNumber}</h1>
        </div>
        {/* Satu paket: tombolnya di sini. Beberapa paket: tombolnya di atas form masing-masing. */}
        {visibleShipments.length <= 1 && reportButton(visibleShipments[0]?.id ?? null)}
      </div>

      {order.needsReQc && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-300 text-xs text-rose-900 flex items-center gap-2">
          <RotateCcw className="w-3.5 h-3.5 text-rose-700 shrink-0" />
          <span>
            <strong>Perlu QC Ulang:</strong>{' '}
            {order.reQcReason || 'RMA ini dijadwalkan untuk QC ulang.'}
          </span>
        </div>
      )}

      {/* Form QC Terpisah Per Kedatangan Fisik */}
      <div className="space-y-10">
        {visibleShipments.length > 0 ? (
          visibleShipments.map((sh) => (
            <div key={`${order.id}-${sh.id}`}>
              {visibleShipments.length > 1 && <div className="mb-2 flex justify-end">{reportButton(sh.id)}</div>}
              <LockableForm lock={locks[sh.id]}>
                <ShipmentQcFormCard
                  order={order}
                  item={itemOfForm(order.returnItems, sh)}
                  shipment={sh}
                  qcCategories={qcCategories}
                  qcActions={qcActions}
                  startBlank={startBlank && !isReQcRound(sh)}
                  reQcTargets={reQcTargets[sh.id]}
                  storageClaims={storageClaims}
                  returnHref={returnHref}
                  draftOwnerId={locks[sh.id] ? null : userId}
                />
              </LockableForm>
            </div>
          ))
        ) : (
          <LockableForm lock={locks['']}>
            <ShipmentQcFormCard
              order={order}
              item={order.returnItems[0]}
              shipment={null}
              qcCategories={qcCategories}
              qcActions={qcActions}
              startBlank={startBlank}
              storageClaims={storageClaims}
              returnHref={returnHref}
              draftOwnerId={locks[''] ? null : userId}
            />
          </LockableForm>
        )}
      </div>
    </div>
  );
}
