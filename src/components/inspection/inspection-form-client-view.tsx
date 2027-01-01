'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PENDING_QC_HREF } from '@/constants/inspection';
import { ArrowLeft, Lock, RotateCcw, Info } from 'lucide-react';
import { arrivalsOnly, isReQcRound, itemOfForm, recordOfForm } from '@/lib/qc-form-name';
import type { ReQcRequestOption } from '@/lib/re-qc-request';
import { INSTRUCTION_STATUS_LABELS } from '@/lib/rl-instruction';
import { ReportMissingButton, type MissingReport } from '@/components/inspection/report-missing-button';
import { RequestReQcButton } from '@/components/inspection/request-re-qc-button';
import {
  ShipmentQcFormCard,
  type QcOptionItem,
  type ReturnItemWithInspection,
  type ReturnOrderWithItems,
  type ShipmentWithInspection,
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
  /** Permintaan QC Ulang per ID paket susulan yang formnya masih bisa diisi. */
  reQcRequests: Record<string, ReQcRequestOption>;
  returnHref: string;
  userId: string;
}

/** Tiket QC ulang yang ditolak SC atau dibatalkan RL setelah paket susulan ini diterima QC. */
function closedRequestOf(item: ReturnItemWithInspection | undefined, shipment: ShipmentWithInspection) {
  const ticket = item?.instructions?.[0];
  if (!ticket?.closedAt || (ticket.status !== 'REJECTED' && ticket.status !== 'CANCELLED')) return null;
  return shipment.qcReceivedAt && new Date(ticket.closedAt) >= new Date(shipment.qcReceivedAt) ? ticket : null;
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
  reQcRequests,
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
  const requestable = visibleShipments.filter((sh) => reQcRequests[sh.id]);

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

      {requestable.map((sh) => {
        const closed = closedRequestOf(itemOfForm(order.returnItems, sh), sh);
        return (
          <div key={sh.id} className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-start gap-2">
            <Info className="w-4 h-4 text-[#0A66C2] shrink-0 mt-0.5" />
            <div className="space-y-2">
              <p>
                <strong>Paket susulan <span className="font-mono">{sh.trackingNumber}</span>.</strong> Kalau barang pertama perlu diperiksa
                bersama, minta QC Ulang supaya SC menurunkannya dari rak. Kalau tidak perlu, isi form di bawah.
              </p>
              {closed && (
                <p className="font-medium text-rose-700">
                  Tiket {closed.ticketNumber} {INSTRUCTION_STATUS_LABELS[closed.status].toLowerCase()}
                  {closed.rejectReason ? ` SC: ${closed.rejectReason}` : '.'}
                </p>
              )}
              <RequestReQcButton
                {...reQcRequests[sh.id]}
                shipmentId={sh.id}
                rmaNumber={order.rmaNumber}
                trackingNumber={sh.trackingNumber}
                onRequested={() => router.refresh()}
              />
            </div>
          </div>
        );
      })}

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
                  item={itemOfForm(order.returnItems, sh) ?? order.returnItems[0]}
                  shipment={sh}
                  qcCategories={qcCategories}
                  qcActions={qcActions}
                  startBlank={startBlank && !isReQcRound(sh)}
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
              returnHref={returnHref}
              draftOwnerId={locks[''] ? null : userId}
            />
          </LockableForm>
        )}
      </div>
    </div>
  );
}
