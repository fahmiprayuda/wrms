'use client';

import React from 'react';
import { X, Printer, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ManifestModalProps {
  manifest: any | null;
  onClose: () => void;
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function HandoverManifestModal({ manifest, onClose }: ManifestModalProps) {
  if (!manifest) return null;

  const formattedDate = new Date(manifest.createdAt).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const adminName = manifest.receivedBy?.name || 'Admin Inbound';

  const manifestItems =
    manifest.returnShipments && manifest.returnShipments.length > 0
      ? manifest.returnShipments.map((rs: any) => ({
          id: rs.id,
          rmaNumber: rs.returnOrder?.rmaNumber || '—',
          trackingNumber: rs.trackingNumber,
          koliCount: rs.koliCount,
          isSupplementary: rs.shipmentType === 'SUPPLEMENTARY',
        }))
      : manifest.returnOrders || [];

  const handlePrint = () => {
    const rowsHtml =
      manifestItems.length > 0
        ? manifestItems
            .map(
              (ro: any, idx: number) => `
              <tr>
                <td style="text-align:center;color:#64748b;">${idx + 1}</td>
                <td style="font-family:monospace;font-weight:700;color:#0A66C2;">${escapeHtml(ro.rmaNumber)}${ro.isSupplementary ? ' <span style="font-size:9px;background:#fef3c7;color:#92400e;padding:1px 4px;border-radius:3px;">SUSULAN</span>' : ''}</td>
                <td style="font-family:monospace;">${escapeHtml(ro.trackingNumber)}</td>
                <td style="text-align:right;font-family:monospace;font-weight:700;">${escapeHtml(ro.koliCount)} Koli</td>
              </tr>
            `
            )
            .join('')
        : `<tr><td colspan="4" style="text-align:center;color:#94a3b8;padding:16px;">Tidak ada rincian paket terlampir.</td></tr>`;

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="utf-8" />
        <title>Bukti Serah Terima - ${escapeHtml(manifest.manifestNumber)}</title>
        <style>
          @page { size: A4; margin: 14mm; }
          * { box-sizing: border-box; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
            color: #0f172a;
            margin: 0;
            padding: 0;
            font-size: 12px;
            line-height: 1.45;
          }
          .header {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            border-bottom: 2px solid #0f172a;
            padding-bottom: 12px;
            margin-bottom: 16px;
          }
          .brand { display: flex; align-items: center; gap: 10px; }
          .logo {
            width: 30px; height: 30px; background: #0A66C2; color: #fff;
            border-radius: 4px; display: flex; align-items: center; justify-content: center;
            font-weight: 800; font-size: 12px;
            -webkit-print-color-adjust: exact; print-color-adjust: exact;
          }
          .title { font-size: 15px; font-weight: 800; text-transform: uppercase; margin: 0; }
          .subtitle { font-size: 11px; color: #64748b; margin: 2px 0 0 0; }
          .meta-right { text-align: right; }
          .meta-label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 600; }
          .manifest-no { font-family: monospace; font-size: 14px; font-weight: 700; color: #0A66C2; }
          .grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 12px;
            padding: 12px;
            background: #f8fafc;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            margin-bottom: 18px;
            -webkit-print-color-adjust: exact; print-color-adjust: exact;
          }
          .grid-label { font-size: 10px; text-transform: uppercase; color: #64748b; display: block; }
          .grid-val { font-weight: 700; font-size: 12px; }
          h3 { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; margin: 0 0 8px 0; }
          table { width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1; margin-bottom: 16px; }
          th {
            background: #f1f5f9; color: #334155; font-size: 11px; font-weight: 700;
            text-align: left; padding: 8px 10px; border-bottom: 1px solid #cbd5e1;
            -webkit-print-color-adjust: exact; print-color-adjust: exact;
          }
          td { padding: 7px 10px; border-bottom: 1px solid #e2e8f0; font-size: 11px; }
          .notes {
            padding: 10px; background: #f8fafc; border: 1px solid #e2e8f0;
            border-radius: 4px; margin-bottom: 20px; font-size: 11px;
          }
          .signatures {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 48px;
            margin-top: 32px;
            text-align: center;
            page-break-inside: avoid;
          }
          .sig-role { color: #475569; font-weight: 600; margin-bottom: 64px; }
          .sig-line { border-top: 1px solid #334155; padding-top: 6px; margin: 0 24px; font-weight: 700; }
          .sig-sub { font-size: 10px; color: #64748b; margin-top: 2px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="brand">
              <div class="logo">WR</div>
              <h1 class="title">PT Global Digital Niaga (Blibli)</h1>
            </div>
            <p class="subtitle">Warehouse Return Center — Bukti Serah Terima Fisik Paket Retur</p>
          </div>
          <div class="meta-right">
            <div class="meta-label">Nomor Bukti Manifest</div>
            <div class="manifest-no">${escapeHtml(manifest.manifestNumber)}</div>
            <div class="subtitle">${escapeHtml(formattedDate)}</div>
          </div>
        </div>

        <div class="grid">
          <div>
            <span class="grid-label">Mitra Ekspedisi</span>
            <span class="grid-val">${escapeHtml(manifest.logisticsPartner)}</span>
          </div>
          <div>
            <span class="grid-label">Nama Kurir / Driver</span>
            <span class="grid-val">${escapeHtml(manifest.driverName)}</span>
          </div>
          <div>
            <span class="grid-label">No. Polisi Kendaraan</span>
            <span class="grid-val" style="font-family:monospace;">${escapeHtml(manifest.vehiclePlate || '—')}</span>
          </div>
          <div>
            <span class="grid-label">Total Koli Fisik</span>
            <span class="grid-val" style="font-family:monospace;color:#0A66C2;">${escapeHtml(manifest.totalKoli)} Koli (${escapeHtml(manifest.totalPackages)} Paket)</span>
          </div>
        </div>

        <h3>Daftar Paket Fisik yang Diserahterimakan</h3>
        <table>
          <thead>
            <tr>
              <th style="width:40px;text-align:center;">No.</th>
              <th>Kode Retur (RMA)</th>
              <th>No. Resi (AWB)</th>
              <th style="text-align:right;">Koli</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        ${manifest.notes
        ? `<div class="notes"><strong>Catatan Khusus:</strong> ${escapeHtml(manifest.notes)}</div>`
        : ''
      }

        <div class="signatures">
          <div>
            <div class="sig-role">Yang Menyerahkan (Kurir / Ekspedisi)</div>
            <div class="sig-line">( ${escapeHtml(manifest.driverName)} )</div>
            <div class="sig-sub">${escapeHtml(manifest.logisticsPartner)}</div>
          </div>
          <div>
            <div class="sig-role">Yang Menerima (Admin Inbound Gudang)</div>
            <div class="sig-line">( ${escapeHtml(adminName)} )</div>
            <div class="sig-sub">Warehouse Return Center • ${escapeHtml(formattedDate)}</div>
          </div>
        </div>
      </body>
      </html>
    `;

    // Gunakan hidden iframe agar cetak 100% bersih tanpa terpotong modal/sidebar
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(htmlContent);
      doc.close();

      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          document.body.removeChild(iframe);
        }, 1000);
      }, 150);
    } else {
      window.print();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs print:static print:inset-auto print:bg-white print:p-0">
      <div className="bg-white rounded-lg border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 print:max-h-none print:border-0 print:shadow-none print:overflow-visible">
        {/* Header Actions */}
        <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50 print:hidden">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Bukti Serah Terima Ekspedisi Terbit
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="primary" size="sm" onClick={handlePrint} className="gap-1.5">
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak Bukti (Print)</span>
            </Button>
            <button
              onClick={onClose}
              className="p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Official Slip Area */}
        <div className="p-8 overflow-y-auto space-y-6 text-slate-900 font-sans print:p-0 print:overflow-visible">
          {/* Slip Header */}
          <div className="border-b-2 border-slate-900 pb-4 flex justify-between items-start">
            <div>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 bg-[#0A66C2] rounded flex items-center justify-center text-white font-bold text-xs">
                  WR
                </div>
                <h1 className="text-base font-extrabold tracking-tight text-slate-900 uppercase">
                  PT Global Digital Niaga (Blibli)
                </h1>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Warehouse Return Center — Bukti Serah Terima Fisik Paket Retur
              </p>
            </div>
            <div className="text-right">
              <div className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">
                Nomor Bukti Manifest
              </div>
              <div className="font-mono text-sm font-bold text-[#0A66C2]">
                {manifest.manifestNumber}
              </div>
              <div className="text-[10px] text-slate-400 font-mono mt-0.5">{formattedDate}</div>
            </div>
          </div>

          {/* Info Metadata Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded bg-slate-50 border border-slate-200 text-xs">
            <div>
              <span className="text-[10px] text-slate-500 block uppercase font-medium">Mitra Ekspedisi</span>
              <span className="font-semibold text-slate-900">{manifest.logisticsPartner}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-500 block uppercase font-medium">Nama Kurir / Driver</span>
              <span className="font-semibold text-slate-900">{manifest.driverName}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-500 block uppercase font-medium">No. Polisi Kendaraan</span>
              <span className="font-mono font-semibold text-slate-900">{manifest.vehiclePlate || '—'}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-500 block uppercase font-medium">Total Koli Fisik</span>
              <span className="font-mono font-bold text-[#0A66C2] text-sm">
                {manifest.totalKoli} Koli ({manifest.totalPackages} Paket)
              </span>
            </div>
          </div>

          {/* Scanned Items Table (Tanpa Detail Barang) */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Daftar Paket Fisik yang Diserahterimakan
            </h3>
            <div className="border border-slate-200 rounded overflow-hidden">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2 px-3">No.</th>
                    <th className="py-2 px-3">Kode Retur (RMA)</th>
                    <th className="py-2 px-3">No. Resi (AWB)</th>
                    <th className="py-2 px-3 text-right">Koli</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-sans">
                  {manifestItems.length > 0 ? (
                    manifestItems.map((ro: any, idx: number) => (
                      <tr key={ro.id} className="hover:bg-slate-50/50">
                        <td className="py-2 px-3 font-mono text-slate-400">{idx + 1}</td>
                        <td className="py-2 px-3 font-mono font-bold text-[#0A66C2]">
                          <span>{ro.rmaNumber}</span>
                          {ro.isSupplementary && (
                            <span className="ml-1.5 px-1.5 py-0.2 rounded text-[9px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                              SUSULAN
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-800">
                          {ro.trackingNumber}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900">
                          {ro.koliCount} Koli
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="py-4 text-center text-slate-400">
                        Tidak ada rincian paket terlampir.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {manifest.notes && (
            <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-xs text-slate-600">
              <span className="font-semibold text-slate-700">Catatan Khusus:</span> {manifest.notes}
            </div>
          )}

          {/* Signature Box */}
          <div className="pt-6 grid grid-cols-2 gap-8 text-center text-xs">
            <div className="space-y-14">
              <div className="text-slate-600 font-semibold">
                Penyerah (Kurir / Ekspedisi)
              </div>
              <div>
                <div className="border-t border-slate-400 pt-1.5 mx-6 font-semibold text-slate-900">
                  ( {manifest.driverName} )
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">{manifest.logisticsPartner}</div>
              </div>
            </div>

            <div className="space-y-14">
              <div className="text-slate-600 font-semibold">
                Penerima
              </div>
              <div>
                <div className="border-t border-slate-400 pt-1.5 mx-6 font-semibold text-slate-900">
                  ( {adminName} )
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Warehouse Return Center
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3 border-t border-slate-200 flex justify-end gap-2 bg-slate-50 print:hidden">
          <Button variant="outline" size="md" onClick={handlePrint} className="gap-1.5">
            <Printer className="w-3.5 h-3.5" />
            <span>Print Manifest</span>
          </Button>
          <Button variant="primary" size="md" onClick={onClose}>
            Tutup
          </Button>
        </div>
      </div>
    </div>
  );
}
