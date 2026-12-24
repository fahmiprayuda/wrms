'use client';

import type { QcResultRecord } from '@/types/views';
import React, { useState } from 'react';
import Link from 'next/link';
import {
  FileCheck2,
  Search,
  Eye,
  Printer,
  X,
  UserCheck,
  ClipboardCheck,
} from 'lucide-react';
import { GradeBadge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { generateBarcodeSvgString } from '@/lib/barcode';

interface QcOption {
  id: string;
  code: string;
  label: string;
}

interface QcResultsClientViewProps {
  initialRecords: QcResultRecord[];
  categories: QcOption[];
  actions: QcOption[];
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

function getShipmentLabel(shipment?: QcResultRecord['shipment']) {
  if (!shipment) return 'Main';
  if (shipment.shipmentType === 'RETURN_FROM_SC') {
    return `Return from SC #${shipment.shipmentSeq}`;
  }
  if (shipment.shipmentType === 'RETURN_FROM_MP') {
    return `Return from MP #${shipment.shipmentSeq}`;
  }
  if (shipment.shipmentType === 'SUPPLEMENTARY') {
    return `Follow-up #${shipment.shipmentSeq}`;
  }
  return 'Main';
}

export function printQcResultSlip(record: QcResultRecord) {
  const order = record.returnItem?.returnOrder;
  const item = record.returnItem;
  if (!order || !item) return;

  const barcodeSvg = generateBarcodeSvgString(order.rmaNumber, {
    height: 44,
    barWidth: 1.7,
  });

  const escapeHtml = (val: unknown) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const arrivalLabel = getShipmentLabel(record.shipment);
  const inspectedAtText = formatDateTime(record.inspectedAt);

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="utf-8" />
      <title>QC Result - ${escapeHtml(order.rmaNumber)}</title>
      <style>
        body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 20px; font-size: 12px; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
        .title { font-size: 16px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; }
        .subtitle { font-size: 11px; color: #475569; margin-top: 3px; }
        .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; margin-bottom: 12px; }
        .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: bold; margin-bottom: 2px; }
        .val { font-size: 12px; font-weight: 600; color: #0f172a; }
        .highlight { background: #f8fafc; border: 1.5px solid #0f172a; border-radius: 6px; padding: 10px 12px; margin-bottom: 12px; }
        .row { display: flex; margin-bottom: 4px; }
        .row-k { width: 130px; color: #475569; flex-shrink: 0; }
        .row-v { font-weight: 600; color: #0f172a; }
        .sig-box { margin-top: 20px; display: flex; justify-content: flex-end; }
        .sig { width: 220px; text-align: center; }
        .sig-line { border-top: 1px solid #0f172a; margin-top: 46px; padding-top: 4px; font-weight: bold; }
        @media print { body { margin: 8px; } }
      </style>
    </head>
    <body>
      <div class="header">
        <div>
          <div class="title">Hasil Pemeriksaan QC (QC Result)</div>
          <div class="subtitle">Kedatangan: ${escapeHtml(arrivalLabel)} • ${escapeHtml(inspectedAtText)}</div>
        </div>
        <div>${barcodeSvg}</div>
      </div>

      <div class="box">
        <div class="row"><div class="row-k">Nama Produk</div><div class="row-v">: ${escapeHtml(item.productName)}</div></div>
        <div class="row"><div class="row-k">SKU</div><div class="row-v">: ${escapeHtml(item.sku)}</div></div>
        <div class="row"><div class="row-k">Qty</div><div class="row-v">: ${escapeHtml(item.quantity)} pcs</div></div>
        <div class="row"><div class="row-k">No. RMA</div><div class="row-v">: ${escapeHtml(order.rmaNumber)}</div></div>
        <div class="row"><div class="row-k">No. Order ID-Item</div><div class="row-v">: ${escapeHtml(order.orderItemId || '—')}</div></div>
        <div class="row"><div class="row-k">Alasan Return</div><div class="row-v">: ${escapeHtml(order.notes || '—')}</div></div>
      </div>

      <div class="highlight">
        <div class="grid2">
          <div>
            <div class="label">Kategori Hasil QC (Kelompok Storage)</div>
            <div class="val" style="font-size: 14px;">${escapeHtml(record.qcCategoryLabel || record.grade || '—')}</div>
          </div>
          <div>
            <div class="label">Action Tindak Lanjut Barang</div>
            <div class="val" style="font-size: 14px;">${escapeHtml(record.qcActionLabel || '—')}</div>
          </div>
        </div>
      </div>

      <div class="box">
        <div class="grid2" style="margin-bottom: 8px;">
          <div><div class="label">Kondisi Segel</div><div class="val">${record.sealIntact ? 'Segel Utuh' : 'Segel Terbuka / Rusak'}</div></div>
          <div><div class="label">Kesesuaian Barang</div><div class="val">${record.matchesDescription ? 'Sesuai Deskripsi' : 'Tidak Sesuai'}</div></div>
        </div>
        <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #e2e8f0;">
          <div class="label">Deskripsi Hasil Pengecekan Fisik</div>
          <div>${escapeHtml(record.physicalCondition || '—')}</div>
        </div>
        ${
          record.notes
            ? `<div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #e2e8f0;">
                <div class="label">Catatan Tambahan QC</div>
                <div>${escapeHtml(record.notes)}</div>
              </div>`
            : ''
        }
      </div>

      <div class="sig-box">
        <div class="sig">
          <div class="label">Diperiksa Oleh (Tim QC)</div>
          <div class="sig-line">${escapeHtml(record.inspector?.name || 'Petugas QC')}</div>
        </div>
      </div>

      <script>
        window.onload = function() { window.print(); };
      </script>
    </body>
    </html>
  `;

  const win = window.open('', '_blank', 'width=820,height=700');
  if (win) {
    win.document.write(htmlContent);
    win.document.close();
  }
}

export function QcResultsClientView({
  initialRecords,
  categories,
  actions,
}: QcResultsClientViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [selectedRecord, setSelectedRecord] = useState<QcResultRecord | null>(null);

  const filteredRecords = initialRecords.filter((rec) => {
    if (categoryFilter !== 'ALL' && rec.qcCategoryCode !== categoryFilter) {
      return false;
    }
    if (actionFilter !== 'ALL' && rec.qcActionCode !== actionFilter) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const order = rec.returnItem?.returnOrder;
      const item = rec.returnItem;
      const matchRma = order?.rmaNumber?.toLowerCase().includes(q);
      const matchOrder = order?.orderItemId?.toLowerCase().includes(q);
      const matchProduct = item?.productName?.toLowerCase().includes(q);
      const matchSku = item?.sku?.toLowerCase().includes(q);
      const matchInspector = rec.inspector?.name?.toLowerCase().includes(q);
      return matchRma || matchOrder || matchProduct || matchSku || matchInspector;
    }
    return true;
  });

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-5 h-5 text-[#0A66C2]" />
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              QC Result Archive
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Archive of all completed QC inspection results — view details, photos, and print slips to attach to items.
          </p>
        </div>

        <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right self-start md:self-auto">
          <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
            Total QC Results
          </span>
          <span className="text-base font-bold text-emerald-600 font-mono">
            {filteredRecords.length}{' '}
            <span className="text-xs text-slate-400 font-normal">records</span>
          </span>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-lg border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search RMA, Order ID, Product, SKU, or QC Inspector..."
            className="w-full text-xs pl-8 pr-3 py-2 rounded border border-slate-200 bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#0A66C2]"
          />
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="text-xs px-3 py-2 rounded border border-slate-200 bg-white focus:outline-hidden focus:ring-1 focus:ring-[#0A66C2]"
          >
            <option value="ALL">All Storage Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="text-xs px-3 py-2 rounded border border-slate-200 bg-white focus:outline-hidden focus:ring-1 focus:ring-[#0A66C2]"
          >
            <option value="ALL">All Actions</option>
            {actions.map((a) => (
              <option key={a.id} value={a.code}>
                {a.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4">RMA Code</th>
                <th className="py-3 px-4">Product Name</th>
                <th className="py-3 px-4 text-center">Quantity</th>
                <th className="py-3 px-4">QC Category &amp; Action</th>
                <th className="py-3 px-4">QC Inspector</th>
                <th className="py-3 px-4">Inspected At</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    No QC inspection results match the current filter.
                  </td>
                </tr>
              ) : (
                filteredRecords.map((rec) => {
                  const order = rec.returnItem?.returnOrder;
                  const item = rec.returnItem;
                  const arrivalLabel = getShipmentLabel(rec.shipment);

                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <Link
                          href={`/rma/${encodeURIComponent(order?.rmaNumber || '')}`}
                          className="font-mono font-bold text-[#0A66C2] hover:underline"
                        >
                          {order?.rmaNumber || '—'}
                        </Link>
                        {arrivalLabel !== 'Main' && (
                          <span className="ml-1.5 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                            {arrivalLabel}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div
                          className="font-medium text-slate-900 truncate"
                          title={item?.productName}
                        >
                          {item?.productName || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {item?.quantity || 1}
                      </td>
                      <td className="py-3 px-4">
                        {rec.qcCategoryLabel ? (
                          <div className="space-y-0.5">
                            <span className="inline-block px-2 py-0.5 rounded bg-blue-50 text-[#0A66C2] border border-blue-200 text-[10px] font-semibold">
                              {rec.qcCategoryLabel}
                            </span>
                            {rec.qcActionLabel && (
                              <div className="text-[10px] text-slate-500">
                                → {rec.qcActionLabel}
                              </div>
                            )}
                          </div>
                        ) : (
                          <GradeBadge grade={rec.grade} />
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-medium text-slate-800">
                        <span className="inline-flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                          {rec.inspector?.name || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {formatDateTime(rec.inspectedAt)}
                      </td>
                      <td className="py-3 px-4">
                        {order?.status ? <StatusBadge status={order.status} /> : '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedRecord(rec)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:text-[#0A66C2] hover:border-[#0A66C2] transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => printQcResultSlip(rec)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0A66C2] bg-blue-50/50 text-xs font-medium text-[#0A66C2] hover:bg-blue-100/70 transition-colors"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Print</span>
                        </button>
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
                  QC Result — {selectedRecord.returnItem?.returnOrder?.rmaNumber} (
                  {getShipmentLabel(selectedRecord.shipment)})
                </h3>
              </div>
              <div className="flex items-center gap-2">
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
              <dl className="rounded-md bg-slate-50 border border-slate-200 divide-y divide-slate-200/70 text-xs">
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">RMA No.</dt>
                  <dd className="col-span-2 font-mono font-bold text-slate-900">
                    {selectedRecord.returnItem?.returnOrder?.rmaNumber || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Order No.</dt>
                  <dd className="col-span-2 font-mono text-slate-800">
                    {selectedRecord.returnItem?.returnOrder?.orderItemId || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Product Name</dt>
                  <dd className="col-span-2 font-semibold text-slate-900">
                    {selectedRecord.returnItem?.productName || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Quantity</dt>
                  <dd className="col-span-2 font-mono font-semibold text-slate-800">
                    {selectedRecord.returnItem?.quantity ?? '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">SKU</dt>
                  <dd className="col-span-2 font-mono text-slate-800">
                    {selectedRecord.returnItem?.sku || '—'}
                  </dd>
                </div>
                <div className="px-3.5 py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">Return Reason</dt>
                  <dd className="col-span-2 text-slate-700">
                    {selectedRecord.returnItem?.returnOrder?.notes || '—'}
                  </dd>
                </div>
              </dl>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-md border border-slate-200 bg-blue-50/40">
                  <span className="text-[10px] uppercase font-semibold text-slate-500 block mb-1">
                    QC Result Category (Storage Group)
                  </span>
                  <span className="text-sm font-bold text-[#0A66C2]">
                    {selectedRecord.qcCategoryLabel || selectedRecord.grade || '—'}
                  </span>
                </div>
                <div className="p-3 rounded-md border border-slate-200 bg-emerald-50/40">
                  <span className="text-[10px] uppercase font-semibold text-slate-500 block mb-1">
                    Follow-up Action
                  </span>
                  <span className="text-sm font-bold text-emerald-700">
                    {selectedRecord.qcActionLabel || '—'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-2.5 rounded border border-slate-200">
                  <span className="text-[10px] uppercase text-slate-500 block">
                    Seal Condition
                  </span>
                  <span className="font-semibold text-slate-800">
                    {selectedRecord.sealIntact ? 'Seal Intact' : 'Seal Broken / Open'}
                  </span>
                </div>
                <div className="p-2.5 rounded border border-slate-200">
                  <span className="text-[10px] uppercase text-slate-500 block">
                    Item Match
                  </span>
                  <span className="font-semibold text-slate-800">
                    {selectedRecord.matchesDescription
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
    </div>
  );
}
