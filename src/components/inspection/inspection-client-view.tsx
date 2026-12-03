'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ScanBarcode,
  Search,
  AlertTriangle,
  ArrowRight,
  UserCheck,
  ClipboardCheck,
  PackageCheck,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  StatusBadge,
  GradeBadge,
} from '@/components/ui/badge';
import {
  getRecordForShipment,
  type ReturnOrderWithItems,
  type ReturnItemWithInspection,
  type ShipmentWithInspection,
  type InspectionRecordItem,
} from '@/components/inspection/shipment-qc-form-card';
import {
  QcManifestReceiptPanel,
  type IncomingQcManifest,
} from '@/components/inspection/qc-manifest-receipt-panel';

interface InspectionClientViewProps {
  initialOrders: ReturnOrderWithItems[];
  initialManifests?: IncomingQcManifest[];
}

interface QueueEntry {
  entryKey: string;
  order: ReturnOrderWithItems;
  shipment: ShipmentWithInspection | null;
  item: ReturnItemWithInspection | undefined;
  record: InspectionRecordItem | null;
  isPending: boolean;
}

export function InspectionClientView({
  initialOrders,
  initialManifests = [],
}: InspectionClientViewProps) {
  const router = useRouter();
  const orders = initialOrders;
  const manifests = initialManifests;

  const pendingReceiptCount = manifests.reduce((acc, m) => {
    const shPending = m.returnShipments.filter((s) => !s.qcReceivedAt).length;
    const ordPending = m.returnOrders.filter((o) => !o.qcReceivedAt).length;
    return acc + shPending + ordPending;
  }, 0);

  const [activeTab, setActiveTab] = useState<'MANIFEST' | 'PENDING' | 'GRADED' | 'ALL'>(
    'MANIFEST'
  );
  const [searchQuery, setSearchQuery] = useState('');

  const [scannedRma, setScannedRma] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const scannerInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeTab !== 'MANIFEST') {
      scannerInputRef.current?.focus();
    }
  }, [activeTab]);

  // Flatten orders menjadi 1 baris per kedatangan fisik (ReturnShipment) yang sudah divalidasi masuk QC
  const queueEntries: QueueEntry[] = orders.flatMap<QueueEntry>((order) => {
    const item = order.returnItems[0] || null;
    const shipments = order.shipments || [];
    const receivedShipments = shipments.filter(
      (sh) => Boolean(sh.qcHandoverAt) && Boolean(sh.qcReceivedAt)
    );

    if (shipments.length > 0) {
      return receivedShipments.map((sh) => {
        const rec = getRecordForShipment(item, sh);
        return {
          entryKey: sh.id,
          order,
          shipment: sh,
          item: item ?? undefined,
          record: rec,
          isPending: !rec || Boolean(order.needsReQc),
        };
      });
    }

    if (!order.qcReceivedAt) {
      return [];
    }

    // Fallback untuk data lama yang belum memiliki ReturnShipment
    const rec = item?.inspectionRecords?.[0] || null;
    return [
      {
        entryKey: order.id,
        order,
        shipment: null,
        item: item ?? undefined,
        record: rec,
        isPending: (!rec && !item?.currentGrade) || Boolean(order.needsReQc),
      },
    ];
  });

  const handleOpenQcForm = (rmaNumber: string, shipmentId?: string | null) => {
    const base = `/inspection/${encodeURIComponent(rmaNumber)}`;
    router.push(shipmentId ? `${base}?shipmentId=${encodeURIComponent(shipmentId)}` : base);
  };

  const handleScanSubmit = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const code = scannedRma.trim().toUpperCase();
      if (!code) return;

      // Prioritaskan entry yang masih belum di-QC jika ada multi-kedatangan
      const matchedEntries = queueEntries.filter(
        (entry) =>
          entry.order.rmaNumber.toUpperCase() === code ||
          (entry.shipment?.trackingNumber || entry.order.trackingNumber).toUpperCase() === code
      );

      const target =
        matchedEntries.find((m) => m.isPending) || matchedEntries[0];

      if (target) {
        setErrorMessage('');
        setScannedRma('');
        handleOpenQcForm(target.order.rmaNumber, target.shipment?.id);
      } else {
        setErrorMessage(`Package with code "${code}" was not found in the QC queue.`);
      }
    }
  };

  const filteredEntries = queueEntries.filter((entry) => {
    if (activeTab === 'PENDING' && !entry.isPending) return false;
    if (activeTab === 'GRADED' && entry.isPending) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchRma = entry.order.rmaNumber.toLowerCase().includes(q);
      const matchAwb = (entry.shipment?.trackingNumber || entry.order.trackingNumber)
        .toLowerCase()
        .includes(q);
      const matchItem = entry.order.returnItems.some(
        (it) => it.productName.toLowerCase().includes(q) || it.sku.toLowerCase().includes(q)
      );
      return matchRma || matchAwb || matchItem;
    }

    return true;
  });

  const pendingCount = queueEntries.filter((e) => e.isPending).length;
  const gradedCount = queueEntries.length - pendingCount;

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
          <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
            <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
              QC Completed
            </span>
            <span className="text-base font-bold text-emerald-600 font-mono">
              {gradedCount} <span className="text-xs text-slate-400 font-normal">pkgs</span>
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

        <button
          type="button"
          onClick={() => setActiveTab('GRADED')}
          className={clsx(
            'inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors -mb-px',
            activeTab === 'GRADED'
              ? 'border-[#0A66C2] text-[#0A66C2]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          )}
        >
          <span>QC Completed</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-emerald-50 text-emerald-700 border border-emerald-200">
            {gradedCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ALL')}
          className={clsx(
            'inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors -mb-px',
            activeTab === 'ALL'
              ? 'border-[#0A66C2] text-[#0A66C2]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          )}
        >
          <span>All</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-slate-100 text-slate-700 border border-slate-200">
            {queueEntries.length}
          </span>
        </button>
      </div>

      {activeTab === 'MANIFEST' ? (
        <QcManifestReceiptPanel
          manifests={manifests}
          onValidated={() => router.refresh()}
        />
      ) : (
        <>

      {/* FAST SCANNER BARCODE CELL UNTUK QC */}
      <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <ScanBarcode className="w-4 h-4 text-[#0A66C2]" />
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Quick Barcode Scan at QC Station
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-500 flex-wrap">
            <span>Quick Pick:</span>
            {queueEntries.slice(0, 3).map((entry) => (
              <button
                key={entry.entryKey}
                onClick={() => handleOpenQcForm(entry.order.rmaNumber, entry.shipment?.id)}
                className="text-[11px] font-mono px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-[#0A66C2] border border-blue-200 transition-colors"
              >
                {entry.order.rmaNumber}
                {entry.shipment && entry.shipment.shipmentSeq > 1
                  ? ` (#${entry.shipment.shipmentSeq})`
                  : ''}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <input
            ref={scannerInputRef}
            type="text"
            value={scannedRma}
            onChange={(e) => setScannedRma(e.target.value)}
            onKeyDown={handleScanSubmit}
            placeholder="Scan RMA Code (e.g., RMA100101) or AWB Number and press Enter..."
            className="w-full px-3.5 py-2.5 rounded-md border border-slate-300 font-mono text-sm bg-slate-50/50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2] focus:border-transparent transition-all placeholder:text-slate-400"
          />
          <div className="absolute right-3 top-2.5 pointer-events-none text-slate-400 text-xs flex items-center gap-1">
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 font-semibold">
              Enter ↵
            </span>
          </div>
        </div>

        {errorMessage && (
          <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>

      {/* ANTREAN MEJA QC (TABLE VIEW — 1 BARIS PER KEDATANGAN FISIK) */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              {activeTab === 'PENDING'
                ? 'Pending QC Queue'
                : activeTab === 'GRADED'
                  ? 'QC Completed Items'
                  : 'All QC Desk Items'}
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
                {(activeTab === 'PENDING' || activeTab === 'ALL') && (
                  <th className="py-3 px-4">Handed Over By</th>
                )}
                <th className="py-3 px-4">QC Validator</th>
                {(activeTab === 'GRADED' || activeTab === 'ALL') && (
                  <th className="py-3 px-4">QC Inspector</th>
                )}
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">QC Result</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td
                    colSpan={activeTab === 'ALL' ? 10 : 9}
                    className="py-8 text-center text-slate-400"
                  >
                    No return packages match the current filter.
                  </td>
                </tr>
              ) : (
                filteredEntries.map((entry) => {
                  const { order, shipment, item, record } = entry;
                  const handoverAdminName =
                    shipment?.qcHandoverManifest?.handedOverBy?.name ||
                    order.qcHandoverManifest?.handedOverBy?.name ||
                    order.receivedBy?.name ||
                    '—';
                  const qcValidatorName =
                    shipment?.qcReceivedBy?.name ||
                    order.qcReceivedBy?.name ||
                    '—';
                  const qcExecutorName = record?.inspector?.name || '—';
                  const isRepeatArrival =
                    shipment?.shipmentType && shipment.shipmentType !== 'MAIN';
                  const repeatLabel =
                    shipment?.shipmentType === 'RETURN_FROM_SC'
                      ? `Return from SC #${shipment?.shipmentSeq}`
                      : shipment?.shipmentType === 'RETURN_FROM_MP'
                        ? `Return from MP #${shipment?.shipmentSeq}`
                        : `Follow-up #${shipment?.shipmentSeq}`;
                  const targetHref = shipment
                    ? `/inspection/${encodeURIComponent(order.rmaNumber)}?shipmentId=${encodeURIComponent(shipment.id)}`
                    : `/inspection/${encodeURIComponent(order.rmaNumber)}`;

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
                          {isRepeatArrival && (
                            <span
                              className={clsx(
                                'px-1.5 py-0.2 rounded text-[10px] font-semibold border',
                                shipment?.shipmentType === 'RETURN_FROM_SC'
                                  ? 'bg-purple-100 text-purple-800 border-purple-200'
                                  : shipment?.shipmentType === 'RETURN_FROM_MP'
                                    ? 'bg-rose-100 text-rose-800 border-rose-200'
                                    : 'bg-amber-100 text-amber-800 border-amber-200'
                              )}
                            >
                              {repeatLabel}
                            </span>
                          )}
                          {order.needsReQc && (
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-rose-100 text-rose-800 border border-rose-200">
                              Re-QC
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-medium text-slate-900 truncate" title={item?.productName}>
                          {item?.productName || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {item?.quantity || 1}
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-slate-700 whitespace-nowrap">
                        {shipment?.koliCount ?? order.koliCount ?? 1}
                      </td>
                      {(activeTab === 'PENDING' || activeTab === 'ALL') && (
                        <td className="py-3 px-4 text-slate-700 font-medium whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                            {handoverAdminName}
                          </span>
                        </td>
                      )}
                      <td className="py-3 px-4 text-slate-700 font-medium whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <PackageCheck className="w-3.5 h-3.5 text-[#0A66C2]" />
                          {qcValidatorName}
                        </span>
                      </td>
                      {(activeTab === 'GRADED' || activeTab === 'ALL') && (
                        <td className="py-3 px-4 text-slate-700 font-medium whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                            {qcExecutorName}
                          </span>
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <StatusBadge status={order.status} />
                      </td>
                      <td className="py-3 px-4">
                        {record?.qcCategoryLabel ? (
                          <div className="space-y-0.5">
                            <span className="inline-block px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-[#0A66C2] border border-blue-200">
                              {record.qcCategoryLabel}
                            </span>
                            {record.qcActionLabel && (
                              <div className="text-[10px] text-slate-500">
                                → {record.qcActionLabel}
                              </div>
                            )}
                          </div>
                        ) : (
                          <GradeBadge grade={record?.grade || null} />
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Link
                          href={targetHref}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:text-[#0A66C2] hover:border-[#0A66C2] transition-colors"
                        >
                          <span>{entry.isPending ? 'Inspect QC' : 'View / Edit QC'}</span>
                          <ArrowRight className="w-3 h-3" />
                        </Link>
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
