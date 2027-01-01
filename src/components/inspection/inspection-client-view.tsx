'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import { koliLabel } from '@/constants/koli';
import { awbsOfItem, isSameCode, rmasOfAwb } from '@/lib/shared-awb';
import { isReQcRound, itemOfForm } from '@/lib/qc-form-name';
import { pendingQcEntries } from '@/lib/qc-queue';
import { arrivalsOfRound } from '@/lib/re-qc-coverage';
import { awaitingScanRows, isAwaitingScan } from '@/lib/qc-receive';
import { isArrivalInspected, matchMissingScan, missingReportBlock, type MissingPackage } from '@/lib/investigation';
import { ArrivalBadge } from '@/components/inspection/arrival-badge';
import { QueueActionMenu } from '@/components/inspection/queue-action-menu';
import Link from 'next/link';
import { INCOMPLETE_ITEM_LABEL } from '@/lib/item-completion';
import { useRouter } from 'next/navigation';
import {
  ScanBarcode,
  Search,
  AlertTriangle,
  ClipboardCheck,
  PackageCheck,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  type ReturnOrderWithItems,
  type ReturnItemWithInspection,
  type ShipmentWithInspection,
} from '@/components/inspection/shipment-qc-form-card';
import {
  QcManifestReceiptPanel,
  type IncomingQcManifest,
} from '@/components/inspection/qc-manifest-receipt-panel';
import { PcsNote } from '@/components/ui/pcs-note';

type QueueOrder = ReturnOrderWithItems & { lockedShipmentIds: string[] };

interface InspectionClientViewProps {
  initialOrders: QueueOrder[];
  initialManifests?: IncomingQcManifest[];
  currentUser: { id: string; role: string | null };
  /** Paket yang dilaporkan tidak ditemukan dan masih dicari. */
  missingPackages: MissingPackage[];
}

interface QueueEntry {
  entryKey: string;
  order: QueueOrder;
  shipment: ShipmentWithInspection | null;
  item: ReturnItemWithInspection | undefined;
  /** Hasil QC yang dibuka lagi dari Investigasi untuk direvisi. */
  revision: boolean;
  /** Alasan formnya belum bisa diisi karena menunggu QC ulang yang dimintanya. */
  waitingFor: string | null;
  href: string;
  /** AWB yang boleh di-scan untuk baris ini. */
  awbs: string[];
}

/** Barang QC ulang membawa label kedatangannya, dan formnya juga menilai paket yang disatukan dengannya. */
function scannableAwbs(order: QueueOrder, shipment: ShipmentWithInspection | null, item: ReturnItemWithInspection | undefined): string[] {
  if (!shipment || !item || !isReQcRound(shipment)) return [shipment?.trackingNumber ?? order.trackingNumber];
  const shipments = (order.shipments ?? []).map((s) => ({ ...s, broughtItems: order.returnItems.filter((i) => i.arrivalId === s.id) }));
  const merging = arrivalsOfRound(shipment, shipments).map((s) => s.trackingNumber);
  return [...new Set([...awbsOfItem({ ...item, returnOrder: { ...order, shipments } }), ...merging])];
}

const packagesOf = (entries: { rmaNumber: string; awbs: string[] }[]) =>
  entries.flatMap(({ rmaNumber, awbs }) => awbs.map((trackingNumber) => ({ rmaNumber, trackingNumber })));

/** Revisi menunjuk barangnya, karena form tanpa itemId membuka barang pertama. */
function qcFormHref(rmaNumber: string, shipmentId?: string | null, itemId?: string | null) {
  const params = new URLSearchParams();
  if (shipmentId) params.set('shipmentId', shipmentId);
  if (itemId) params.set('itemId', itemId);
  const query = params.toString();
  return `/inspection/${encodeURIComponent(rmaNumber)}${query ? `?${query}` : ''}`;
}

const reportManifest = ({ qcHandoverManifest: m }: ShipmentWithInspection) =>
  m ? { manifestNumber: m.manifestNumber, completedAt: m.completedAt ?? null } : null;

export function InspectionClientView({
  initialOrders,
  initialManifests = [],
  currentUser,
  missingPackages,
}: InspectionClientViewProps) {
  const router = useRouter();
  const orders = initialOrders;
  const manifests = initialManifests;

  const pendingReceiptCount = manifests.reduce((total, m) => total + awaitingScanRows(m).length, 0);

  const [activeTab, setActiveTab] = useUrlTab('tab', ['MANIFEST', 'PENDING'], 'MANIFEST');
  const [searchQuery, setSearchQuery] = useState('');

  const [scannedRma, setScannedRma] = useState('');
  const [notFoundCode, setNotFoundCode] = useState('');
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const scannerInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeTab !== 'MANIFEST') {
      scannerInputRef.current?.focus();
    }
  }, [activeTab]);

  const queueEntries: QueueEntry[] = orders.flatMap((order) =>
    pendingQcEntries(order).map(({ shipment, item, revision, waitingFor }) => ({
      entryKey: `${order.id}-${shipment?.id ?? ''}-${item?.id ?? ''}`,
      order,
      shipment,
      item,
      revision,
      waitingFor,
      href: qcFormHref(order.rmaNumber, shipment?.id, revision ? item?.id : null),
      awbs: scannableAwbs(order, shipment, item),
    }))
  );

  /** Scan paket yang sedang dicari menutup kasusnya. `true` bila kodenya milik paket seperti itu. */
  const handleMissingScan = async (code: string): Promise<boolean> => {
    setNotice(null);
    const inQc = packagesOf([
      ...queueEntries.map((e) => ({ rmaNumber: e.order.rmaNumber, awbs: e.awbs })),
      ...manifests.flatMap((m) =>
        m.returnShipments
          .filter(isAwaitingScan)
          .map((s) => ({ rmaNumber: s.returnOrder.rmaNumber, awbs: s.awbs ?? [s.trackingNumber] }))
      ),
    ]);
    const match = matchMissingScan(missingPackages, inQc, code);
    if (!match) return false;
    if ('problem' in match) {
      setNotice({ ok: false, message: match.problem });
      return true;
    }
    try {
      const res = await fetch('/api/investigations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ investigationId: match.found.investigationId, action: 'FOUND_AT_QC', scannedCode: code }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menutup investigasi.');
      setNotice({ ok: true, message: `${match.found.rmaNumber}: ${json.message}` });
      setActiveTab('PENDING');
      router.refresh();
    } catch (err) {
      setNotice({ ok: false, message: (err as Error).message });
    }
    return true;
  };

  const handleScanSubmit = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const code = scannedRma.trim().toUpperCase();
      if (!code) return;

      if (await handleMissingScan(code)) {
        setNotFoundCode('');
        setScannedRma('');
        return;
      }

      // AWB berisi beberapa RMA: tampilkan semuanya supaya petugas memilih.
      const packages = packagesOf(queueEntries.map((e) => ({ rmaNumber: e.order.rmaNumber, awbs: e.awbs })));
      if (rmasOfAwb(packages, code).length > 1) {
        setNotFoundCode('');
        setScannedRma('');
        setSearchQuery(code);
        return;
      }

      const matches = queueEntries.filter(
        (entry) =>
          isSameCode(entry.order.rmaNumber, code) || entry.awbs.some((awb) => isSameCode(awb, code))
      );
      // Form QC ulang didahulukan dari form yang menunggunya.
      const fillable = matches.filter((entry) => !entry.waitingFor);
      // Beberapa paket RMA yang sama menunggu QC: tampilkan semuanya supaya petugas memilih yang dipegangnya.
      if (fillable.length > 1) {
        setNotFoundCode('');
        setScannedRma('');
        setSearchQuery(code);
        return;
      }
      const target = fillable[0] ?? matches[0];

      if (target) {
        setNotFoundCode('');
        setScannedRma('');
        router.push(target.href);
      } else {
        setNotFoundCode(code);
        setScannedRma('');
      }
    }
  };

  const filteredEntries = queueEntries.filter((entry) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchRma = entry.order.rmaNumber.toLowerCase().includes(q);
      const matchAwb = entry.awbs.some((awb) => awb.toLowerCase().includes(q));
      const matchItem = entry.order.returnItems.some(
        (it) => it.productName.toLowerCase().includes(q) || it.sku.toLowerCase().includes(q)
      );
      return matchRma || matchAwb || matchItem;
    }

    return true;
  });

  const pendingCount = queueEntries.length;

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              QC Inspection &amp; Return Desk
            </h1>
            <span className="text-xs px-2 py-0.5 rounded font-mono bg-blue-50 text-[#0A66C2] font-semibold border border-blue-200">
              Station BAY-QC-01
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Validate incoming manifests or scan/select an RMA package from the queue to open the QC inspection form.
          </p>
        </div>

        {/* Quick KPI stats */}
        <div className="flex items-center gap-3">
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              Awaiting Manifest Validation
            </span>
            <span className="text-base font-bold text-[#0A66C2] font-mono">
              {pendingReceiptCount} <span className="text-xs text-slate-400 font-normal">pkgs</span>
            </span>
          </div>
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              Pending QC
            </span>
            <span className="text-base font-bold text-amber-600 font-mono">
              {pendingCount} <span className="text-xs text-slate-400 font-normal">pkgs</span>
            </span>
          </div>
        </div>
      </div>

      {/* TOP-LEVEL TABS */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('MANIFEST')}
          className={clsx(
            'inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors -mb-px',
            activeTab === 'MANIFEST'
              ? 'border-[#0A66C2] text-[#0A66C2]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          )}
        >
          <PackageCheck className="w-4 h-4" />
          <span>Manifest Receipt (Cross-Check)</span>
          {pendingReceiptCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-amber-100 text-amber-800 border border-amber-200">
              {pendingReceiptCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('PENDING')}
          className={clsx(
            'inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors -mb-px',
            activeTab === 'PENDING'
              ? 'border-[#0A66C2] text-[#0A66C2]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          )}
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>Pending QC Queue</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-slate-100 text-slate-700 border border-slate-200">
            {pendingCount}
          </span>
        </button>
      </div>

      {notice && (
        <p
          role="status"
          className={clsx(
            'p-3 rounded-md border text-xs',
            notice.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'
          )}
        >
          {notice.message}
        </p>
      )}

      {activeTab === 'MANIFEST' ? (
        <QcManifestReceiptPanel
          manifests={manifests}
          currentUser={currentUser}
          onValidated={() => router.refresh()}
          onMissingScan={handleMissingScan}
        />
      ) : (
        <>

          {/* FAST SCANNER BARCODE CELL UNTUK QC */}
          <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <ScanBarcode className="w-4 h-4 text-[#0A66C2]" />
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Quick Barcode Scan at QC Station
              </span>
            </div>

            <div className="relative">
              <input
                ref={scannerInputRef}
                type="text"
                value={scannedRma}
                onChange={(e) => setScannedRma(e.target.value)}
                onKeyDown={handleScanSubmit}
                placeholder="Scan RMA"
                className="w-full px-3.5 py-2.5 rounded-md border border-slate-300 font-mono text-sm bg-slate-50/50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2] focus:border-transparent transition-all placeholder:text-slate-400"
              />
              <div className="absolute right-3 top-2.5 pointer-events-none text-slate-400 text-xs flex items-center gap-1">
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 font-semibold">
                  Enter ↵
                </span>
              </div>
            </div>

            {notFoundCode && (
              <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>
                  <strong className="font-mono">{notFoundCode}</strong> tidak ada di antrean QC. Kalau sudah selesai
                  QC, cek di{' '}
                  <Link href={`/qc-results?q=${encodeURIComponent(notFoundCode)}`} className="font-semibold underline">
                    QC Result
                  </Link>
                  .
                </span>
              </div>
            )}
          </div>

          {/* ANTREAN MEJA QC (TABLE VIEW — 1 BARIS PER KEDATANGAN FISIK) */}
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/50">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Pending QC Queue
                </span>
                <span className="text-xs font-mono text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
                  {filteredEntries.length} Packages
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Search */}
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search RMA / Product Name..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="text-xs pl-7 pr-3 py-1.5 rounded border border-slate-200 bg-white focus:outline-hidden focus:ring-1 focus:ring-[#0A66C2] w-52"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                    <th className="py-3 px-4">RMA Code</th>
                    <th className="py-3 px-4">Product Name</th>
                    <th className="py-3 px-4 text-center">Quantity</th>
                    <th className="py-3 px-4 text-center">Colli</th>
                    <th className="py-3 px-4">QC Validator</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {filteredEntries.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 text-center text-slate-400"
                      >
                        No return packages match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredEntries.map((entry) => {
                      const { order, shipment, item, revision, waitingFor } = entry;
                      // Paket susulan yang belum dinilai belum punya qty sendiri.
                      const counted = itemOfForm(order.returnItems, shipment) && item;
                      const qcValidatorName =
                        shipment?.qcReceivedBy?.name ||
                        order.qcReceivedBy?.name ||
                        '—';
                      const inspected = isArrivalInspected(
                        order.returnItems.flatMap((it) => it.inspectionRecords ?? []),
                        shipment
                      );

                      return (
                        <tr key={entry.entryKey} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <Link
                                href={`/rma/${encodeURIComponent(order.rmaNumber)}`}
                                className="font-mono font-bold text-[#0A66C2] hover:underline"
                              >
                                {order.rmaNumber}
                              </Link>
                              <ArrivalBadge shipment={shipment} />
                              {order.needsReQc && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-rose-100 text-rose-800 border border-rose-200">
                                  Re-QC
                                </span>
                              )}
                              {revision && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                                  Revisi hasil QC
                                </span>
                              )}
                            </div>
                            {waitingFor && <p className="mt-1 max-w-64 whitespace-normal text-[11px] font-medium text-amber-800">{waitingFor}</p>}
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            <div className="font-medium text-slate-900 truncate" title={item?.productName}>
                              {item?.productName ?? (
                                <span className="inline-flex px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px]">
                                  {INCOMPLETE_ITEM_LABEL}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {counted?.quantity ?? '—'}
                            {counted && <PcsNote item={counted} />}
                          </td>
                          <td className="py-3 px-4 text-center font-mono text-slate-700 whitespace-nowrap">
                            {isReQcRound(shipment) ? '—' : koliLabel(shipment ?? order)}
                          </td>
                          <td className="py-3 px-4 text-slate-700 font-medium whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <PackageCheck className="w-3.5 h-3.5 text-[#0A66C2]" />
                              {qcValidatorName}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <QueueActionMenu
                              inspectHref={entry.href}
                              inspectLabel={revision ? 'Revisi QC' : waitingFor ? 'Lihat Form' : item ? 'Inspect QC' : 'Lengkapi Data'}
                              report={
                                inspected || revision
                                  ? null
                                  : {
                                      returnOrderId: order.id,
                                      shipmentId: shipment?.id ?? null,
                                      rmaNumber: order.rmaNumber,
                                      trackingNumber: shipment?.trackingNumber || order.trackingNumber,
                                      blockedReason: missingReportBlock({
                                        rmaNumber: order.rmaNumber,
                                        qcReceivedAt: shipment?.qcReceivedAt ?? order.qcReceivedAt,
                                        manifest: shipment ? reportManifest(shipment) : null,
                                        inspected,
                                        reQc: isReQcRound(shipment),
                                      }),
                                    }
                              }
                              onReported={(message) => {
                                setNotice({ ok: true, message });
                                router.refresh();
                              }}
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
