'use client';

import { koliLabel } from '@/constants/koli';
import { itemOfForm, mainItemOf, type ArrivalRef } from '@/lib/qc-form-name';
import { groupByAwb, isSameCode, rmasOfAwb, sharedAwbMessage } from '@/lib/shared-awb';
import React, { useState, useRef, useEffect } from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import Link from 'next/link';
import { PrintLink } from '@/components/surat-jalan/print-link';
import { ArrivalBadge } from '@/components/inspection/arrival-badge';
import { ReportMissingButton } from '@/components/inspection/report-missing-button';
import { CompleteHandoverBar } from '@/components/inspection/complete-handover-bar';
import { canCompleteHandover } from '@/lib/qc-rejection';
import { isAwaitingScan } from '@/lib/qc-receive';
import { INCOMPLETE_ITEM_LABEL } from '@/lib/item-completion';
import type { QtyWithPcs } from '@/lib/units';
import { PcsNote } from '@/components/ui/pcs-note';
import {
  ScanBarcode,
  CheckCircle2,
  PackageCheck,
  Clock,
  UserCheck,
  FileText,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { clsx } from 'clsx';

export interface IncomingManifestItemOrder {
  id: string;
  rmaNumber: string;
  trackingNumber: string;
  courierName: string;
  koliCount: number;
  qcReceivedAt?: string | Date | null;
  qcReceivedBy?: { id: string; name: string; email?: string } | null;
  returnItems: (QtyWithPcs & {
    id: string;
    sku: string;
    productName: string;
    arrivalId: string | null;
    inspectionRecords?: { shipmentId: string | null }[];
  })[];
}

export interface IncomingManifestShipment {
  id: string;
  shipmentSeq: number;
  shipmentType: string;
  trackingNumber: string;
  courierName: string;
  koliCount: number;
  boxId?: string | null;
  boxIndex?: number | null;
  boxRmaCount?: number | null;
  qcReceivedAt?: string | Date | null;
  qcReceivedBy?: { id: string; name: string; email?: string } | null;
  reQcSeq: number;
  /** Hanya untuk QC ulang: semua AWB RMA-nya, karena label di barang bisa yang mana pun. */
  awbs?: string[];
  /** Hanya untuk QC ulang: belum di-scan dan sedang dicari di Investigasi. */
  missing?: boolean;
  /** Hanya untuk QC ulang: barang yang diperiksa di putaran ini. */
  rlInstruction?: { returnItemId: string } | null;
  returnOrder: IncomingManifestItemOrder;
}

export interface IncomingQcManifest {
  id: string;
  /** Surat jalan QC ulang dari Stock Control (Issue #113), bukan manifest dari Inbound. */
  reQc?: boolean;
  manifestNumber: string;
  totalKoli: number;
  totalPackages: number;
  createdAt: string | Date;
  handedOverBy: { id: string; name: string; email?: string };
  receivedByQcId: string | null;
  receivedByQcName: string | null;
  completedAt: string | Date | null;
  completedBy: { name: string } | null;
  notes: string | null;
  returnShipments: IncomingManifestShipment[];
  returnOrders: IncomingManifestItemOrder[];
}

interface ManifestRow {
  rowKey: string;
  kind: 'shipment' | 'order';
  id: string;
  rmaNumber: string;
  trackingNumber: string;
  courierName: string;
  koliCount: number;
  boxId?: string | null;
  boxIndex?: number | null;
  boxRmaCount?: number | null;
  /** Null untuk data lama tanpa baris kedatangan. */
  arrival: ArrivalRef | null;
  awbs: string[];
  missing: boolean;
  returnOrderId: string;
  /** Null bila RMA belum punya data barang. */
  productName: string | null;
  sku: string;
  count: QtyWithPcs | null;
  qcReceivedAt?: string | Date | null;
  qcReceivedByName?: string | null;
}

interface QcManifestReceiptPanelProps {
  manifests: IncomingQcManifest[];
  currentUser: { id: string; role: string | null };
  onValidated: () => void;
  /** Menangani scan paket yang sedang diinvestigasi; `true` bila kodenya milik paket seperti itu. */
  onMissingScan: (code: string) => Promise<boolean>;
}

function mapManifestRows(manifest: IncomingQcManifest): ManifestRow[] {
  const shipmentRows: ManifestRow[] = manifest.returnShipments.map((sh) => {
    const main = mainItemOf(sh.returnOrder.returnItems);
    return {
      rowKey: `sh-${sh.id}`,
      kind: 'shipment',
      id: sh.id,
      rmaNumber: sh.returnOrder.rmaNumber,
      trackingNumber: sh.trackingNumber,
      courierName: sh.courierName,
      koliCount: sh.koliCount,
      boxId: sh.boxId,
      boxIndex: sh.boxIndex,
      boxRmaCount: sh.boxRmaCount,
      arrival: sh,
      awbs: sh.awbs ?? [sh.trackingNumber],
      missing: Boolean(sh.missing),
      returnOrderId: sh.returnOrder.id,
      productName: main?.productName ?? null,
      sku: main?.sku || '—',
      // Isi paket susulan baru diketahui setelah dinilai (Issue #139).
      count: itemOfForm(sh.returnOrder.returnItems, sh) ?? null,
      qcReceivedAt: sh.qcReceivedAt,
      qcReceivedByName: sh.qcReceivedBy?.name || null,
    };
  });

  const legacyOrderRows: ManifestRow[] = manifest.returnOrders.map((ord) => {
    const main = mainItemOf(ord.returnItems);
    return {
      rowKey: `ord-${ord.id}`,
      kind: 'order',
      id: ord.id,
      rmaNumber: ord.rmaNumber,
      trackingNumber: ord.trackingNumber,
      courierName: ord.courierName,
      koliCount: ord.koliCount,
      arrival: null,
      awbs: [ord.trackingNumber],
      missing: false,
      returnOrderId: ord.id,
      productName: main?.productName ?? null,
      sku: main?.sku || '—',
      count: main ?? null,
      qcReceivedAt: ord.qcReceivedAt,
      qcReceivedByName: ord.qcReceivedBy?.name || null,
    };
  });

  return groupByAwb([...shipmentRows, ...legacyOrderRows]);
}

export function QcManifestReceiptPanel({
  manifests,
  currentUser,
  onValidated,
  onMissingScan,
}: QcManifestReceiptPanelProps) {
  const [filterMode, setFilterMode] = useUrlTab('manifest', ['PENDING', 'ALL'], 'PENDING');
  const [scanInput, setScanInput] = useState('');
  // Fallback manual (barcode rusak): baris yang sedang diisi alasannya.
  const [manualRowKey, setManualRowKey] = useState<string | null>(null);
  const [manualReason, setManualReason] = useState('');
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const scannerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    scannerRef.current?.focus();
  }, []);

  const enriched = manifests.map((m) => {
    const rows = mapManifestRows(m);
    const receivedCount = rows.filter((r) => Boolean(r.qcReceivedAt)).length;
    return { manifest: m, rows, receivedCount };
  });

  const visibleManifests = enriched
    .filter((entry) => {
      if (filterMode === 'PENDING' && entry.manifest.completedAt) return false;
      if (scanInput.trim()) {
        const q = scanInput.trim().toLowerCase();
        const matchManifest = entry.manifest.manifestNumber.toLowerCase().includes(q);
        const matchRow = entry.rows.some(
          (r) =>
            r.rmaNumber.toLowerCase().includes(q) ||
            r.awbs.some((awb) => awb.toLowerCase().includes(q)) ||
            r.sku.toLowerCase().includes(q)
        );
        return matchManifest || matchRow;
      }
      return true;
    })
    .sort(
      (a, b) =>
        new Date(b.manifest.createdAt).getTime() -
        new Date(a.manifest.createdAt).getTime()
    );

  // Penerimaan QC wajib berbasis scan fisik (Issue #36). MANUAL hanya fallback barcode rusak.
  type ReceiveEvidence =
    | { method: 'SCAN'; scannedCode: string }
    | { method: 'MANUAL'; manualReason: string };

  const submitValidation = async (
    rowsToValidate: ManifestRow[],
    actionKey: string,
    evidence: ReceiveEvidence
  ) => {
    if (rowsToValidate.length === 0) return;

    const shipmentIds = rowsToValidate
      .filter((r) => r.kind === 'shipment')
      .map((r) => r.id);
    const orderIds = rowsToValidate
      .filter((r) => r.kind === 'order')
      .map((r) => r.id);

    setSubmittingKey(actionKey);
    setFeedback(null);

    try {
      const res = await fetch('/api/inspection/receive-manifest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shipmentIds, orderIds, ...evidence }),
      });
      const json = await res.json();

      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: json.error || 'Gagal memvalidasi penerimaan paket.',
        });
        return;
      }

      setManualRowKey(null);
      setManualReason('');

      setFeedback({
        type: 'success',
        message:
          json.message ||
          `${rowsToValidate.length} paket berhasil divalidasi & masuk ke Antrean Meja QC.`,
      });
      onValidated();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat memvalidasi penerimaan QC.',
      });
    } finally {
      setSubmittingKey(null);
    }
  };

  const handleScanEnter = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = scanInput.trim().toUpperCase();
    if (!code) return;

    if (await onMissingScan(code)) {
      setFeedback(null);
      setScanInput('');
      return;
    }

    // Cek apakah cocok dengan nomor manifest — cukup filter ke manifest tsb
    const matchedManifest = enriched.find(
      (entry) => entry.manifest.manifestNumber.toUpperCase() === code
    );
    if (matchedManifest) {
      setFeedback({
        type: 'warning',
        message: `Menampilkan manifest ${matchedManifest.manifest.manifestNumber}. Scan RMA/Resi paketnya untuk memvalidasi penerimaan fisik.`,
      });
      return;
    }

    // Cari RMA atau resi di semua manifest
    const allRows = enriched.flatMap((entry) => entry.rows);
    const matchedRows = allRows.filter(
      (r) =>
        isSameCode(r.rmaNumber, code) || r.awbs.some((awb) => isSameCode(awb, code))
    );

    if (matchedRows.length === 0) {
      setFeedback({
        type: 'error',
        message: `Kode "${code}" tidak ditemukan di manifest serah terima QC mana pun.`,
      });
      return;
    }

    const awbRmas = rmasOfAwb(
      allRows.flatMap((r) => r.awbs.map((trackingNumber) => ({ rmaNumber: r.rmaNumber, trackingNumber }))),
      code
    );
    if (awbRmas.length > 1) {
      setFeedback({ type: 'warning', message: sharedAwbMessage(code, awbRmas) });
      setScanInput('');
      return;
    }

    const pendingRow = matchedRows.find(isAwaitingScan);
    if (!pendingRow) {
      const first = matchedRows[0];
      setFeedback({
        type: 'warning',
        message: `Paket ${first.rmaNumber} (${first.trackingNumber}) sudah divalidasi oleh ${first.qcReceivedByName || 'tim QC'} sebelumnya.`,
      });
      setScanInput('');
      return;
    }

    setScanInput('');
    await submitValidation([pendingRow], `scan-${pendingRow.rowKey}`, {
      method: 'SCAN',
      scannedCode: code,
    });
  };

  const totalPendingManifests = enriched.filter((e) => !e.manifest.completedAt).length;

  return (
    <div className="space-y-4">
      {/* Scanner Bar untuk Cross-Check Cepat */}
      <div className="bg-white rounded-md border border-slate-200 p-4">
        <div className="flex flex-col md:flex-row md:items-center gap-4">
          <div className="flex-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block mb-1.5">
              Scan to Validate QC Receipt — wajib scan RMA / AWB (atau cari Manifest No.)
            </label>
            <div className="relative flex items-center">
              <ScanBarcode className="w-4 h-4 text-[#0A66C2] absolute left-3 pointer-events-none" />
              <input
                ref={scannerRef}
                type="text"
                value={scanInput}
                onChange={(e) => {
                  setScanInput(e.target.value);
                  if (feedback) setFeedback(null);
                }}
                onKeyDown={handleScanEnter}
                placeholder="Scan RMA / AWB to validate directly into your QC queue, or search QC-MNF-..."
                className="w-full text-sm pl-9 pr-4 py-2 rounded border border-slate-300 focus:outline-hidden focus:ring-1 focus:ring-[#0A66C2] focus:border-[#0A66C2] font-mono bg-slate-50"
              />
            </div>
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded border border-slate-200 text-xs self-start md:self-end">
            <button
              type="button"
              onClick={() => setFilterMode('PENDING')}
              className={clsx(
                'px-3 py-1.5 rounded font-medium transition-colors',
                filterMode === 'PENDING'
                  ? 'bg-[#0A66C2] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              Pending Validation ({totalPendingManifests})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('ALL')}
              className={clsx(
                'px-3 py-1.5 rounded font-medium transition-colors',
                filterMode === 'ALL'
                  ? 'bg-[#0A66C2] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              All Manifests ({enriched.length})
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={clsx(
              'mt-3 p-2.5 rounded border text-xs flex items-center gap-2',
              feedback.type === 'success' &&
              'bg-emerald-50 border-emerald-200 text-emerald-800',
              feedback.type === 'warning' &&
              'bg-amber-50 border-amber-200 text-amber-800',
              feedback.type === 'error' &&
              'bg-rose-50 border-rose-200 text-rose-700'
            )}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}
      </div>

      {/* Daftar Manifest */}
      {visibleManifests.length === 0 ? (
        <div className="bg-white rounded-md border border-slate-200 p-10 text-center text-xs text-slate-400">
          {filterMode === 'PENDING'
            ? 'All handover manifests from Inbound and Stock Control have been validated into the QC queue.'
            : 'No handover manifests to QC yet.'}
        </div>
      ) : (
        visibleManifests.map(({ manifest, rows, receivedCount }) => {
          const pendingRows = rows.filter(isAwaitingScan);

          return (
            <div
              key={manifest.id}
              className="bg-white rounded-md border border-slate-200 overflow-hidden"
            >
              {/* Header Manifest */}
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 font-mono font-bold text-xs text-[#0A66C2]">
                    <FileText className="w-3.5 h-3.5" />
                    {manifest.manifestNumber}
                  </span>
                  {manifest.reQc && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-800 border border-blue-200">
                      QC Ulang
                    </span>
                  )}
                  <span
                    className={clsx(
                      'px-2 py-0.5 rounded text-[10px] font-semibold border',
                      manifest.completedAt
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    )}
                  >
                    {manifest.completedAt
                      ? `Selesai · ${receivedCount} paket diterima`
                      : `${receivedCount}/${rows.length} sudah di-scan`}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Handed over by{' '}
                    <strong className="text-slate-700">
                      {manifest.handedOverBy.name}
                    </strong>
                    {manifest.receivedByQcName && (
                      <> to <strong className="text-slate-700">{manifest.receivedByQcName}</strong></>
                    )}{' '}
                    •{' '}
                    {new Date(manifest.createdAt).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'long',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                {pendingRows.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                    <ScanBarcode className="w-3.5 h-3.5 text-[#0A66C2]" />
                    Scan RMA / AWB tiap paket untuk menerima
                  </span>
                )}
                {/* Surat jalan QC ulang bisa dicetak sejak diserahkan, tanpa menunggu scan QC. */}
                {(manifest.completedAt || manifest.reQc) && (
                  <span className="flex items-center gap-3 text-xs text-slate-600">
                    {manifest.completedBy && <span>Diterima oleh <strong>{manifest.completedBy.name}</strong></span>}
                    <PrintLink type={manifest.reQc ? 'qc-ulang' : 'inbound-qc'} id={manifest.id} />
                  </span>
                )}
              </div>

              {/* Tabel Item dalam Manifest */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/50 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-4">RMA Code</th>
                      <th className="py-2.5 px-4">Product Name</th>
                      <th className="py-2.5 px-4 text-center">Quantity</th>
                      <th className="py-2.5 px-4 text-center">Colli</th>
                      <th className="py-2.5 px-4">QC Validation Status</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {rows.map((row) => {
                      const isReceived = Boolean(row.qcReceivedAt);
                      const isRowSubmitting = submittingKey === `row-${row.rowKey}`;

                      return (
                        <tr
                          key={row.rowKey}
                          className={clsx(
                            'transition-colors',
                            isReceived ? 'bg-emerald-50/20' : 'hover:bg-slate-50/80'
                          )}
                        >
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <Link
                                href={`/rma/${encodeURIComponent(row.rmaNumber)}`}
                                className="font-mono font-bold text-[#0A66C2] hover:underline"
                              >
                                {row.rmaNumber}
                              </Link>
                              <ArrivalBadge shipment={row.arrival} />
                            </div>
                          </td>
                          <td className="py-2.5 px-4 max-w-xs">
                            <div
                              className="font-medium text-slate-900 truncate"
                              title={row.productName ?? undefined}
                            >
                              {row.productName ?? (
                                <span className="inline-flex px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px]">
                                  {INCOMPLETE_ITEM_LABEL}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {row.count?.quantity ?? '—'}
                            {row.count && <PcsNote item={row.count} />}
                          </td>
                          <td className="py-2.5 px-4 text-center font-mono whitespace-nowrap">
                            {manifest.reQc ? '—' : koliLabel(row)}
                          </td>
                          <td className="py-2.5 px-4">
                            {isReceived ? (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-medium">
                                <UserCheck className="w-3.5 h-3.5" />
                                Received by {row.qcReceivedByName || 'QC'}
                              </span>
                            ) : row.missing ? (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-medium">
                                <AlertCircle className="w-3.5 h-3.5" />
                                Tidak ditemukan, sedang dicari
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-medium">
                                <Clock className="w-3.5 h-3.5" />
                                Awaiting QC Cross-Check
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            {isReceived ? (
                              <span className="text-[11px] text-slate-400">
                                In QC Queue
                              </span>
                            ) : row.missing ? (
                              <span className="text-[11px] text-slate-500">Scan barangnya kalau sudah ketemu</span>
                            ) : manualRowKey === row.rowKey ? (
                              <div className="flex flex-col items-end gap-1.5">
                                <input
                                  autoFocus
                                  value={manualReason}
                                  onChange={(e) => setManualReason(e.target.value)}
                                  placeholder="Alasan (mis. barcode rusak)"
                                  className="w-56 px-2 py-1 rounded border border-slate-300 text-xs"
                                />
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isRowSubmitting || manualReason.trim().length < 5}
                                    onClick={() =>
                                      submitValidation([row], `row-${row.rowKey}`, {
                                        method: 'MANUAL',
                                        manualReason: manualReason.trim(),
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 text-white hover:bg-amber-700 text-xs font-medium transition-colors disabled:opacity-50"
                                  >
                                    {isRowSubmitting ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <PackageCheck className="w-3 h-3" />
                                    )}
                                    <span>Terima manual</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setManualRowKey(null);
                                      setManualReason('');
                                    }}
                                    className="px-2 py-1 rounded border border-slate-300 text-slate-600 text-xs hover:bg-slate-50"
                                  >
                                    Batal
                                  </button>
                                </div>
                                <span className="text-[10px] text-amber-700">
                                  Dicatat sebagai MANUAL (tanpa bukti scan) untuk penelusuran.
                                </span>
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-1.5">
                                {manifest.reQc && (
                                  <ReportMissingButton
                                    returnOrderId={row.returnOrderId}
                                    shipmentId={row.id}
                                    rmaNumber={row.rmaNumber}
                                    trackingNumber={row.trackingNumber}
                                    blockedReason={null}
                                    onReported={(message) => {
                                      setFeedback({ type: 'success', message });
                                      onValidated();
                                    }}
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setManualRowKey(row.rowKey);
                                    setManualReason('');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 text-slate-600 bg-white hover:bg-slate-50 text-xs font-medium transition-colors"
                                  title="Hanya jika barcode rusak / tidak terbaca"
                                >
                                  <span>Barcode rusak?</span>
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {manifest.completedAt || manifest.reQc
                ? manifest.notes && <p className="px-4 py-3 border-t border-slate-200 text-xs text-slate-600">{manifest.notes}</p>
                : (
                  <CompleteHandoverBar
                    manifestId={manifest.id}
                    received={receivedCount}
                    missing={pendingRows.map((r) => r.rmaNumber)}
                    canComplete={canCompleteHandover(manifest, currentUser)}
                    receiverName={manifest.receivedByQcName}
                    onCompleted={(message) => {
                      setFeedback({ type: 'success', message });
                      onValidated();
                    }}
                  />
                )}
            </div>
          );
        })
      )}
    </div>
  );
}
