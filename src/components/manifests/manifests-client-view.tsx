'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  FileText,
  Search,
  Printer,
  RefreshCw,
  Truck,
  ClipboardCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HandoverManifestModal } from '@/components/inbound/handover-manifest-modal';
import { HandoverQcManifestModal } from '@/components/inbound/handover-qc-manifest-modal';

interface CourierManifestRecord {
  id: string;
  manifestNumber: string;
  logisticsPartner: string;
  driverName: string;
  vehiclePlate?: string | null;
  totalKoli: number;
  totalPackages: number;
  notes?: string | null;
  createdAt: string | Date;
  receivedBy: {
    name: string;
  };
  returnOrders: Array<{
    id: string;
    rmaNumber: string;
    trackingNumber: string;
    tradeType: string;
    koliCount: number;
  }>;
}

interface QcManifestRecord {
  id: string;
  manifestNumber: string;
  totalKoli: number;
  totalPackages: number;
  notes?: string | null;
  receivedByQcName?: string | null;
  createdAt: string | Date;
  handedOverBy: {
    name: string;
  };
  returnOrders: Array<{
    id: string;
    rmaNumber: string;
    trackingNumber: string;
    courierName?: string;
    koliCount: number;
  }>;
}

interface ManifestsClientViewProps {
  initialCourierManifests: CourierManifestRecord[];
  initialQcManifests: QcManifestRecord[];
}

export function ManifestsClientView({
  initialCourierManifests,
  initialQcManifests,
}: ManifestsClientViewProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'courier' | 'qc'>('courier');
  const [search, setSearch] = useState('');
  const [selectedLogistics, setSelectedLogistics] = useState('ALL');

  const [selectedCourierManifest, setSelectedCourierManifest] = useState<CourierManifestRecord | null>(null);
  const [selectedQcManifest, setSelectedQcManifest] = useState<QcManifestRecord | null>(null);

  const logisticsOptions = Array.from(
    new Set(initialCourierManifests.map((m) => m.logisticsPartner))
  );

  const filteredCourierManifests = initialCourierManifests.filter((m) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      m.manifestNumber.toLowerCase().includes(q) ||
      m.driverName.toLowerCase().includes(q) ||
      m.logisticsPartner.toLowerCase().includes(q) ||
      (m.vehiclePlate && m.vehiclePlate.toLowerCase().includes(q)) ||
      m.returnOrders.some(
        (ro) =>
          ro.rmaNumber.toLowerCase().includes(q) ||
          ro.trackingNumber.toLowerCase().includes(q)
      );

    const matchesLogistics =
      selectedLogistics === 'ALL' || m.logisticsPartner === selectedLogistics;
    return matchesSearch && matchesLogistics;
  });

  const filteredQcManifests = initialQcManifests.filter((m) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      m.manifestNumber.toLowerCase().includes(q) ||
      (m.handedOverBy?.name.toLowerCase().includes(q) ?? false) ||
      (m.receivedByQcName && m.receivedByQcName.toLowerCase().includes(q)) ||
      m.returnOrders.some(
        (ro) =>
          ro.rmaNumber.toLowerCase().includes(q) ||
          ro.trackingNumber.toLowerCase().includes(q) ||
          (ro.courierName && ro.courierName.toLowerCase().includes(q))
      )
    );
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header & Tabs */}
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                History Manifest & Surat Jalan
              </h1>
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-50 text-[#0A66C2] border border-blue-200">
                Arsip Serah Terima
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Riwayat bukti serah terima fisik dan surat jalan antar checkpoint (Kurir ↔ Admin Gudang ↔ Tim QC).
            </p>
          </div>

          <Button
            variant="outline"
            size="md"
            onClick={() => router.refresh()}
            className="gap-1.5 self-start sm:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Data</span>
          </Button>
        </div>

        {/* Sub-Navigation Tabs per Checkpoint */}
        <div className="flex items-center gap-2 border-b border-slate-200 pt-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('courier')}
            className={`pb-2.5 px-3 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'courier'
                ? 'border-[#0A66C2] text-[#0A66C2]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Truck className="w-4 h-4" />
            <span>Kurir ↔ Admin Gudang</span>
            <span className="px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-700 text-[10px] font-mono">
              {initialCourierManifests.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('qc')}
            className={`pb-2.5 px-3 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'qc'
                ? 'border-[#0A66C2] text-[#0A66C2]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>Admin Gudang ↔ Tim QC</span>
            <span className="px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-700 text-[10px] font-mono">
              {initialQcManifests.length}
            </span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder={
              activeTab === 'courier'
                ? 'Cari No. Manifest, Nama Kurir, Kode RMA, atau No. Resi...'
                : 'Cari No. Surat Jalan QC, Admin, Petugas QC, Kode RMA, atau Resi...'
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-9 pl-9 pr-3 bg-slate-50 border border-slate-300 rounded-md text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#0A66C2] focus:ring-2 focus:ring-[#0A66C2]/15 transition-all"
          />
        </div>

        {activeTab === 'courier' && (
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={selectedLogistics}
              onChange={(e) => setSelectedLogistics(e.target.value)}
              className="h-9 px-3 bg-white border border-slate-300 rounded-md text-xs text-slate-700 focus:outline-none focus:border-[#0A66C2]"
            >
              <option value="ALL">Semua Mitra Ekspedisi</option>
              {logisticsOptions.map((partner) => (
                <option key={partner} value={partner}>
                  {partner}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* TAB 1: Kurir <-> Admin Gudang */}
      {activeTab === 'courier' && (
        <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600 font-semibold bg-slate-50/80">
                  <th className="py-3 px-4">NO. BUKTI MANIFEST</th>
                  <th className="py-3 px-4">WAKTU SERAH TERIMA</th>
                  <th className="py-3 px-4">EKSPEDISI & DRIVER</th>
                  <th className="py-3 px-4">TOTAL FISIK</th>
                  <th className="py-3 px-4">ADMIN PENERIMA</th>
                  <th className="py-3 px-4 text-right">AKSI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                {filteredCourierManifests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      Belum ada riwayat bukti manifest kurir yang cocok dengan pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredCourierManifests.map((manifest) => (
                    <tr key={manifest.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-mono font-bold text-sm text-[#0A66C2]">
                          {manifest.manifestNumber}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-slate-600">
                        {new Date(manifest.createdAt).toLocaleString('id-ID', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{manifest.logisticsPartner}</div>
                        <div className="text-[11px] text-slate-500">
                          {manifest.driverName}
                          {manifest.vehiclePlate ? ` • ${manifest.vehiclePlate}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono font-semibold text-slate-900">
                        {manifest.totalKoli} Koli ({manifest.totalPackages} Paket)
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-700">
                        {manifest.receivedBy?.name || 'Admin Inbound'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedCourierManifest(manifest)}
                          className="gap-1.5 text-xs h-7"
                        >
                          <Printer className="w-3.5 h-3.5 text-[#0A66C2]" />
                          <span>Lihat & Print</span>
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Admin Gudang <-> Tim QC */}
      {activeTab === 'qc' && (
        <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600 font-semibold bg-slate-50/80">
                  <th className="py-3 px-4">NO. SURAT JALAN QC</th>
                  <th className="py-3 px-4">WAKTU SERAH TERIMA KE QC</th>
                  <th className="py-3 px-4">ADMIN PENYERAH</th>
                  <th className="py-3 px-4">PETUGAS QC PENERIMA</th>
                  <th className="py-3 px-4">TOTAL FISIK</th>
                  <th className="py-3 px-4 text-right">AKSI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                {filteredQcManifests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      Belum ada riwayat surat jalan handover ke Tim QC.
                    </td>
                  </tr>
                ) : (
                  filteredQcManifests.map((manifest) => (
                    <tr key={manifest.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-mono font-bold text-sm text-[#0A66C2]">
                          {manifest.manifestNumber}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-slate-600">
                        {new Date(manifest.createdAt).toLocaleString('id-ID', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-700 font-medium">
                        {manifest.handedOverBy?.name || 'Admin Inbound'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-700">
                        {manifest.receivedByQcName || 'Petugas QC'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono font-semibold text-slate-900">
                        {manifest.totalKoli} Koli ({manifest.totalPackages} Paket)
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedQcManifest(manifest)}
                          className="gap-1.5 text-xs h-7"
                        >
                          <Printer className="w-3.5 h-3.5 text-[#0A66C2]" />
                          <span>Lihat & Print</span>
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modals */}
      <HandoverManifestModal
        manifest={selectedCourierManifest}
        onClose={() => setSelectedCourierManifest(null)}
      />

      <HandoverQcManifestModal
        manifest={selectedQcManifest}
        onClose={() => setSelectedQcManifest(null)}
      />
    </div>
  );
}
