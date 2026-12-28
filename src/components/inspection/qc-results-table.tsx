'use client';

import type { QcResultRecord } from '@/types/views';
import React, { useRef, useState } from 'react';
import Link from 'next/link';
import {
  EllipsisVertical,
  Eye,
  Lock,
  Pencil,
  Printer,
  X,
  UserCheck,
  ClipboardCheck,
} from 'lucide-react';
import { GradeBadge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useCanOpenPage } from '@/components/ui/action-gate';
import { ActionMenu, actionMenuItemClass } from '@/components/ui/action-menu';
import { PcsNote } from '@/components/ui/pcs-note';
import { QcCheckList } from '@/components/inspection/qc-check-list';
import { describeChecks, destinationLabel } from '@/lib/qc-form';
import { arrivalLabel, qcFormName } from '@/lib/qc-form-name';
import { formatInspectedAt as formatDateTime, printQcResultSlip } from '@/lib/qc-slip';

const editHref = (rec: QcResultRecord) => {
  const params = new URLSearchParams({ itemId: rec.item.id, from: 'qc-results' });
  if (rec.shipmentId) params.set('shipmentId', rec.shipmentId);
  return `/inspection/${encodeURIComponent(rec.order.rmaNumber)}?${params}`;
};

function EditAction({ record }: { record: QcResultRecord }) {
  if (!useCanOpenPage('/inspection')) return null;
  if (record.lock) {
    return (
      <button
        type="button"
        disabled
        title={record.lock}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-xs font-medium text-slate-400 cursor-not-allowed"
      >
        <Lock className="w-3.5 h-3.5" />
        <span>Edit</span>
      </button>
    );
  }
  return (
    <Link
      href={editHref(record)}
      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:text-[#0A66C2] hover:border-[#0A66C2] transition-colors"
    >
      <Pencil className="w-3.5 h-3.5" />
      <span>Edit</span>
    </Link>
  );
}

function ResultActionMenu({ record, onView }: { record: QcResultRecord; onView: () => void }) {
  const canEdit = useCanOpenPage('/inspection');
  return (
    <ActionMenu trigger={<EllipsisVertical className="w-4 h-4" />} ariaLabel={`Aksi ${record.order.rmaNumber}`}>
      <button type="button" onClick={onView} className={actionMenuItemClass}>
        <Eye className="w-3.5 h-3.5 text-[#0A66C2]" />
        View
      </button>
      {!canEdit ? null : record.lock ? (
        <>
          <button type="button" disabled className={actionMenuItemClass}>
            <Lock className="w-3.5 h-3.5" />
            Edit
          </button>
          <p className="w-60 pl-8.5 pr-3 pb-2 text-[11px] leading-snug text-slate-500 whitespace-normal">{record.lock}</p>
        </>
      ) : (
        <Link href={editHref(record)} className={actionMenuItemClass}>
          <Pencil className="w-3.5 h-3.5 text-[#0A66C2]" />
          Edit
        </Link>
      )}
      <button type="button" onClick={() => printQcResultSlip(record)} className={actionMenuItemClass}>
        <Printer className="w-3.5 h-3.5 text-[#0A66C2]" />
        Print
      </button>
    </ActionMenu>
  );
}

/** Tabel hasil QC terbaru beserta detail, riwayat perubahan, dan cetak slip. */
export function QcResultsTable({ records }: { records: QcResultRecord[] }) {
  const [selectedRecord, setSelectedRecord] = useState<QcResultRecord | null>(null);
  // Klik yang hanya menutup menu tidak ikut membuka View. Saat onClick jalan menunya sudah tertutup, jadi dicek di pointerdown.
  const closingMenu = useRef(false);

  const handleRowClick = (e: React.MouseEvent, record: QcResultRecord) => {
    if (closingMenu.current || (e.target as Element).closest('a, button, [popover]')) return;
    // Petugas sedang memblok teks untuk disalin.
    if (window.getSelection()?.toString()) return;
    setSelectedRecord(record);
  };

  return (
    <>
      {/* Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-3">RMA Code</th>
                <th className="py-3 px-3">Product Name</th>
                <th className="py-3 px-3 text-center">Quantity</th>
                <th className="py-3 px-3">Destination</th>
                <th className="py-3 px-3">QC Inspector</th>
                <th className="py-3 px-3">Inspected At</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right sticky right-0 bg-slate-50">Action</th>
              </tr>
            </thead>
            <tbody
              className="divide-y divide-slate-100 text-slate-700"
              onPointerDown={(e) => {
                closingMenu.current = e.currentTarget.querySelector('[popover][data-open]') !== null;
              }}
            >
              {records.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    No QC inspection results match the current filter.
                  </td>
                </tr>
              ) : (
                records.map((rec) => {
                  const { order, item } = rec;

                  return (
                    <tr
                      key={rec.id}
                      onClick={(e) => handleRowClick(e, rec)}
                      className="cursor-pointer hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3 px-3 whitespace-nowrap">
                        <Link
                          href={`/rma/${encodeURIComponent(order.rmaNumber || '')}`}
                          className="font-mono font-bold text-[#0A66C2] hover:underline"
                        >
                          {order.rmaNumber || '—'}
                        </Link>
                        {arrivalLabel(rec.shipment) !== 'Main' && (
                          <span className="ml-1.5 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                            {qcFormName(rec.shipment)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 max-w-xs">
                        <div
                          className="font-medium text-slate-900 truncate"
                          title={item.productName}
                        >
                          {item.productName || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {rec.physicalQuantity ?? item.quantity}
                        <PcsNote item={{ ...rec, quantity: rec.physicalQuantity ?? item.quantity }} />
                        {rec.physicalQuantity !== null && rec.physicalQuantity !== rec.systemQuantity && (
                          <div className="font-sans text-[10px] font-semibold text-amber-700">sistem {rec.systemQuantity}</div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(rec.qcCategoryLabel || rec.qcActionLabel) && (
                            <span className="inline-block px-2 py-0.5 rounded bg-blue-50 text-[#0A66C2] border border-blue-200 text-[11px] font-semibold">
                              {destinationLabel(rec)}
                            </span>
                          )}
                          <GradeBadge grade={rec.grade} />
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-medium text-slate-800">
                        <span className="inline-flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                          {rec.inspector?.name || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {formatDateTime(rec.inspectedAt)}
                        {rec.history.length > 0 && (
                          <div className="mt-0.5 font-sans font-semibold text-amber-700">Diubah {rec.history.length}x</div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {order.status ? <StatusBadge status={order.status} /> : '—'}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap sticky right-0 bg-white">
                        <ResultActionMenu record={rec} onView={() => setSelectedRecord(rec)} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Detail Read-Only QC Result */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg bg-white border border-slate-200 shadow-xl">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#0A66C2]" />
                <h3 className="text-sm font-bold text-slate-900">
                  QC Result — {selectedRecord.order.rmaNumber} · {qcFormName(selectedRecord.shipment)}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <EditAction record={selectedRecord} />
                <Button
                  type="button"
                  size="sm"
                  onClick={() => printQcResultSlip(selectedRecord)}
                >
                  <Printer className="w-3.5 h-3.5 mr-1.5" />
                  Print Label QC
                </Button>
                <button
                  type="button"
                  onClick={() => setSelectedRecord(null)}
                  className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {selectedRecord.lock && (
                <p className="flex items-center gap-2 p-3 rounded-md bg-amber-50 border border-amber-200 text-amber-900">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>Terkunci.</strong> {selectedRecord.lock}
                  </span>
                </p>
              )}
              <dl className="rounded-md bg-slate-50 border border-slate-200 divide-y divide-slate-200/70 text-xs">
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">RMA No.</dt>
                  <dd className="col-span-2 font-mono font-bold text-slate-900">
                    {selectedRecord.order.rmaNumber || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Order No.</dt>
                  <dd className="col-span-2 font-mono text-slate-800">
                    {selectedRecord.order.orderItemId || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Product Name</dt>
                  <dd className="col-span-2 font-semibold text-slate-900">
                    {selectedRecord.item.productName || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Quantity</dt>
                  <dd className="col-span-2 font-mono font-semibold text-slate-800">
                    {selectedRecord.systemQuantity ?? selectedRecord.item.quantity} qty
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">SKU</dt>
                  <dd className="col-span-2 font-mono text-slate-800">
                    {selectedRecord.item.sku || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Return Reason</dt>
                  <dd className="col-span-2 text-slate-700">
                    {selectedRecord.order.notes || '—'}
                  </dd>
                </div>
              </dl>

              <div className="p-3 rounded-md border border-slate-200 bg-blue-50/40 flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-[#0A66C2]">{destinationLabel(selectedRecord)}</span>
                <GradeBadge grade={selectedRecord.grade} />
              </div>

              <QcCheckList record={selectedRecord} />

              <div className="p-3 rounded border border-slate-200 space-y-1">
                <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                  QC Notes
                </span>
                <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {selectedRecord.physicalCondition || '—'}
                </p>
              </div>

              {selectedRecord.notes && (
                <div className="p-3 rounded border border-slate-200 space-y-1">
                  <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                    Additional QC Notes
                  </span>
                  <p className="text-slate-700 whitespace-pre-wrap">
                    {selectedRecord.notes}
                  </p>
                </div>
              )}

              {Array.isArray(selectedRecord.photoUrls) &&
                selectedRecord.photoUrls.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                      QC Photos ({selectedRecord.photoUrls.length})
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {selectedRecord.photoUrls.map((url: string, i: number) => (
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

              {selectedRecord.history.length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-semibold text-slate-900">Hasil sebelumnya</h4>
                  <ol className="divide-y divide-slate-200 rounded border border-slate-200">
                    {selectedRecord.history.map((h) => (
                      <li key={h.id} className="p-3 space-y-1 text-slate-700">
                        <p className="flex flex-wrap justify-between gap-2">
                          <strong className="text-slate-900">
                            {destinationLabel(h)}
                          </strong>
                          <span>
                            {h.inspector.name} · {formatDateTime(h.inspectedAt)}
                          </span>
                        </p>
                        <p className="whitespace-pre-wrap">{h.physicalCondition}</p>
                        <p className="text-slate-500">
                          {describeChecks(h).map((c) => `${c.label}: ${c.value}`).join(' · ')} · {h.photoUrls.length} foto
                          {h.notes ? ` · ${h.notes}` : ''}
                        </p>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>
                  Inspected by:{' '}
                  <strong className="text-slate-800">
                    {selectedRecord.inspector?.name || 'QC Inspector'}
                  </strong>
                </span>
                <span className="font-mono">
                  {formatDateTime(selectedRecord.inspectedAt)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
