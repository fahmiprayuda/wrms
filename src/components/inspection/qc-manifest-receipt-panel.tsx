'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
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
  returnItems: {
    id: string;
    sku: string;
    productName: string;
    quantity: number;
  }[];
}

export interface IncomingManifestShipment {
  id: string;
  shipmentSeq: number;
  shipmentType: string;
  trackingNumber: string;
  courierName: string;
  koliCount: number;
  qcReceivedAt?: string | Date | null;
  qcReceivedBy?: { id: string; name: string; email?: string } | null;
  returnOrder: IncomingManifestItemOrder;
}

export interface IncomingQcManifest {
  id: string;
  manifestNumber: string;
  totalKoli: number;
  totalPackages: number;
  createdAt: string | Date;
  handedOverBy: { id: string; name: string; email?: string };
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
  isSupplementary: boolean;
  shipmentType?: string;
  shipmentSeq?: number;
  productName: string;
  sku: string;
  quantity: number;
  qcReceivedAt?: string | Date | null;
  qcReceivedByName?: string | null;
}

interface QcManifestReceiptPanelProps {
  manifests: IncomingQcManifest[];
  onValidated: () => void;
}

function mapManifestRows(manifest: IncomingQcManifest): ManifestRow[] {
  const shipmentRows: ManifestRow[] = manifest.returnShipments.map((sh) => {
    const firstItem = sh.returnOrder.returnItems[0];
    return {
      rowKey: `sh-${sh.id}`,
      kind: 'shipment',
      id: sh.id,
      rmaNumber: sh.returnOrder.rmaNumber,
      trackingNumber: sh.trackingNumber,
      courierName: sh.courierName,
      koliCount: sh.koliCount,
      isSupplementary: sh.shipmentType !== 'MAIN',
      shipmentType: sh.shipmentType,
      shipmentSeq: sh.shipmentSeq,
      productName: firstItem?.productName || '—',
      sku: firstItem?.sku || '—',
      quantity: firstItem?.quantity || 1,
      qcReceivedAt: sh.qcReceivedAt,
      qcReceivedByName: sh.qcReceivedBy?.name || null,
    };
  });

  const legacyOrderRows: ManifestRow[] = manifest.returnOrders.map((ord) => {
    const firstItem = ord.returnItems[0];
    return {
      rowKey: `ord-${ord.id}`,
      kind: 'order',
      id: ord.id,
      rmaNumber: ord.rmaNumber,
      trackingNumber: ord.trackingNumber,
      courierName: ord.courierName,
      koliCount: ord.koliCount,
      isSupplementary: false,
      productName: firstItem?.productName || '—',
      sku: firstItem?.sku || '—',
      quantity: firstItem?.quantity || 1,
      qcReceivedAt: ord.qcReceivedAt,
      qcReceivedByName: ord.qcReceivedBy?.name || null,
    };
  });

  return [...shipmentRows, ...legacyOrderRows];
}

export function QcManifestReceiptPanel({
  manifests,
  onValidated,
}: QcManifestReceiptPanelProps) {
  const [filterMode, setFilterMode] = useState<'PENDING' | 'ALL'>('PENDING');
  const [scanInput, setScanInput] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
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
    const pendingCount = rows.length - receivedCount;
    return { manifest: m, rows, receivedCount, pendingCount };
  });

  const visibleManifests = enriched
    .filter((entry) => {
      if (filterMode === 'PENDING' && entry.pendingCount === 0) return false;
      if (scanInput.trim()) {
        const q = scanInput.trim().toLowerCase();
        const matchManifest = entry.manifest.manifestNumber.toLowerCase().includes(q);
        const matchRow = entry.rows.some(
          (r) =>
            r.rmaNumber.toLowerCase().includes(q) ||
            r.trackingNumber.toLowerCase().includes(q) ||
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

  const submitValidation = async (
    rowsToValidate: ManifestRow[],
    actionKey: string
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
        body: JSON.stringify({ shipmentIds, orderIds }),
      });
      const json = await res.json();

      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: json.error || 'Gagal memvalidasi penerimaan paket.',
        });
        return;
      }

      setSelectedKeys((prev) => {
        const next = new Set(prev);
        for (const r of rowsToValidate) {
          next.delete(r.rowKey);
        }
        return next;
      });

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

    // Cek apakah cocok dengan nomor manifest — cukup filter ke manifest tsb
    const matchedManifest = enriched.find(
      (entry) => entry.manifest.manifestNumber.toUpperCase() === code
    );
    if (matchedManifest) {
      setFeedback({
        type: 'warning',
        message: `Menampilkan manifest ${matchedManifest.manifest.manifestNumber}. Scan RMA/Resi atau centang barang untuk validasi penerimaan.`,
      });
      return;
    }

    // Cari RMA atau resi di semua manifest
    const allRows = enriched.flatMap((entry) => entry.rows);
    const matchedRows = allRows.filter(
      (r) =>
        r.rmaNumber.toUpperCase() === code ||
        r.trackingNumber.toUpperCase() === code
    );

    if (matchedRows.length === 0) {
      setFeedback({
        type: 'error',
        message: `Kode "${code}" tidak ditemukan di manifest serah terima QC mana pun.`,
      });
      return;
    }

    const pendingRow = matchedRows.find((r) => !r.qcReceivedAt);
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
    await submitValidation([pendingRow], `scan-${pendingRow.rowKey}`);
  };

  const toggleRow = (rowKey: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) {
        next.delete(rowKey);
      } else {
        next.add(rowKey);
      }
      return next;
    });
  };

  const toggleSelectAllPendingInManifest = (rows: ManifestRow[]) => {
    const pendingRows = rows.filter((r) => !r.qcReceivedAt);
    const allSelected =
      pendingRows.length > 0 && pendingRows.every((r) => selectedKeys.has(r.rowKey));

    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const r of pendingRows) next.delete(r.rowKey);
      } else {
        for (const r of pendingRows) next.add(r.rowKey);
      }
      return next;
    });
  };

  const totalPendingManifests = enriched.filter((e) => e.pendingCount > 0).length;

  return (
    <div className="space-y-4">
      {/* Scanner Bar untuk Cross-Check Cepat */}
      <div className="bg-white rounded-md border border-slate-200 p-4">
        <div className="flex flex-col md:flex-row md:items-center gap-4">
          <div className="flex-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block mb-1.5">
              Scan Validasi Masuk QC (No. RMA / Resi / No. Manifest)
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
                placeholder="Scan RMA / Resi untuk langsung validasi masuk ke antrean QC Anda, atau cari QC-MNF-..."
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
              Menunggu Validasi ({totalPendingManifests})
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
              Semua Manifest ({enriched.length})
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
            ? 'Semua manifest serah terima dari Admin Inbound sudah divalidasi masuk ke Antrean QC.'
            : 'Belum ada manifest serah terima dari Admin Inbound ke QC.'}
        </div>
      ) : (
        visibleManifests.map(({ manifest, rows, receivedCount, pendingCount }) => {
          const pendingRows = rows.filter((r) => !r.qcReceivedAt);
          const selectedInManifest = pendingRows.filter((r) =>
            selectedKeys.has(r.rowKey)
          );
          const allPendingSelected =
            pendingRows.length > 0 && selectedInManifest.length === pendingRows.length;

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
                  <span
                    className={clsx(
                      'px-2 py-0.5 rounded text-[10px] font-semibold border',
                      pendingCount === 0
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    )}
                  >
                    {pendingCount === 0
                      ? `Lengkap (${receivedCount}/${rows.length} diterima)`
                      : `${receivedCount}/${rows.length} diterima • ${pendingCount} menunggu`}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Diserahkan oleh{' '}
                    <strong className="text-slate-700">
                      {manifest.handedOverBy.name}
                    </strong>{' '}
                    •{' '}
                    {new Date(manifest.createdAt).toLocaleString('id-ID', {
                      day: '2-digit',
                      month: 'long',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                {pendingRows.length > 0 && (
                  <button
                    type="button"
                    disabled={
                      selectedInManifest.length === 0 ||
                      submittingKey === `batch-${manifest.id}`
                    }
                    onClick={() =>
                      submitValidation(selectedInManifest, `batch-${manifest.id}`)
                    }
                    className={clsx(
                      'inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold transition-colors',
                      selectedInManifest.length > 0
                        ? 'bg-[#0A66C2] text-white hover:bg-[#08539e]'
                        : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    )}
                  >
                    {submittingKey === `batch-${manifest.id}` ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <PackageCheck className="w-3.5 h-3.5" />
                    )}
                    <span>
                      Validasi &amp; Terima Terpilih ({selectedInManifest.length})
                    </span>
                  </button>
                )}
              </div>

              {/* Tabel Item dalam Manifest */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/50 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-4 w-10">
                        {pendingRows.length > 0 && (
                          <input
                            type="checkbox"
                            checked={allPendingSelected}
                            onChange={() => toggleSelectAllPendingInManifest(rows)}
                            className="rounded border-slate-300 text-[#0A66C2] focus:ring-[#0A66C2]"
                            title="Pilih semua yang belum divalidasi"
                          />
                        )}
                      </th>
                      <th className="py-2.5 px-4">Kode RMA</th>
                      <th className="py-2.5 px-4">Nama Produk</th>
                      <th className="py-2.5 px-4 text-center">Quantity</th>
                      <th className="py-2.5 px-4 text-center">Koli</th>
                      <th className="py-2.5 px-4">Status Validasi QC</th>
                      <th className="py-2.5 px-4 text-right">Aksi</th>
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
                          <td className="py-2.5 px-4">
                            <input
                              type="checkbox"
                              disabled={isReceived}
                              checked={!isReceived && selectedKeys.has(row.rowKey)}
                              onChange={() => toggleRow(row.rowKey)}
                              className="rounded border-slate-300 text-[#0A66C2] focus:ring-[#0A66C2] disabled:opacity-40"
                            />
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <Link
                                href={`/rma/${encodeURIComponent(row.rmaNumber)}`}
                                className="font-mono font-bold text-[#0A66C2] hover:underline"
                              >
                                {row.rmaNumber}
                              </Link>
                              {row.isSupplementary && (
                                <span
                                  className={clsx(
                                    'px-1.5 py-0.2 rounded text-[10px] font-semibold border',
                                    row.shipmentType === 'RETURN_FROM_SC'
                                      ? 'bg-purple-100 text-purple-800 border-purple-200'
                                      : row.shipmentType === 'RETURN_FROM_MP'
                                        ? 'bg-rose-100 text-rose-800 border-rose-200'
                                        : 'bg-amber-100 text-amber-800 border-amber-200'
                                  )}
                                >
                                  {row.shipmentType === 'RETURN_FROM_SC'
                                    ? `Balikan SC #${row.shipmentSeq}`
                                    : row.shipmentType === 'RETURN_FROM_MP'
                                      ? `Balikan MP #${row.shipmentSeq}`
                                      : `Susulan #${row.shipmentSeq}`}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 max-w-xs">
                            <div
                              className="font-medium text-slate-900 truncate"
                              title={row.productName}
                            >
                              {row.productName}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {row.quantity}
                          </td>
                          <td className="py-2.5 px-4 text-center font-mono whitespace-nowrap">
                            {row.koliCount}
                          </td>
                          <td className="py-2.5 px-4">
                            {isReceived ? (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-medium">
                                <UserCheck className="w-3.5 h-3.5" />
                                Diterima oleh {row.qcReceivedByName || 'QC'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-medium">
                                <Clock className="w-3.5 h-3.5" />
                                Menunggu Cross-Check QC
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            {isReceived ? (
                              <span className="text-[11px] text-slate-400">
                                Sudah di Antrean
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isRowSubmitting}
                                onClick={() =>
                                  submitValidation([row], `row-${row.rowKey}`)
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0A66C2] text-[#0A66C2] bg-white hover:bg-blue-50 text-xs font-medium transition-colors disabled:opacity-50"
                              >
                                {isRowSubmitting ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <PackageCheck className="w-3 h-3" />
                                )}
                                <span>Validasi</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
