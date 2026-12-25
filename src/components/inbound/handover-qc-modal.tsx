'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Barcode,
  Plus,
  Send,
  Trash2,
  AlertCircle,
  CheckCircle2,
  PackageCheck,
} from 'lucide-react';
import { koliLabel } from '@/constants/koli';
import { missingBoxmates, rmasOfAwb, sharedAwbMessage } from '@/lib/shared-awb';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface QcHandoverCandidate {
  id: string;
  orderId?: string;
  shipmentId?: string | null;
  shipmentSeq?: number;
  shipmentType?: string;
  isPendingQc?: boolean;
  rmaNumber: string;
  trackingNumber: string;
  courierName: string;
  koliCount: number;
  boxId?: string | null;
  boxIndex?: number | null;
  boxRmaCount?: number | null;
  status: string;
  handoverManifest?: {
    id: string;
    manifestNumber: string;
    logisticsPartner: string;
    driverName: string;
  } | null;
}

export interface QcOfficerOption {
  id: string;
  name: string;
  presence: string;
}

interface HandoverQcModalProps {
  isOpen: boolean;
  onClose: () => void;
  receivedOrders: QcHandoverCandidate[];
  qcOfficers: QcOfficerOption[];
  onHandoverSuccess: (handedOverIds: string[], message: string, manifest?: { id: string; manifestNumber: string; createdAt: string }) => void;
}

export function HandoverQcModal({
  isOpen,
  onClose,
  receivedOrders,
  qcOfficers,
  onHandoverSuccess,
}: HandoverQcModalProps) {
  const scannerRef = useRef<HTMLInputElement>(null);
  const [scanCode, setScanCode] = useState('');
  const [stagingOrders, setStagingOrders] = useState<QcHandoverCandidate[]>([]);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanSuccess, setScanSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [receiverId, setReceiverId] = useState('');

  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset form saat modal dibuka
      setScanError(null);
      setScanSuccess(null);
      setTimeout(() => scannerRef.current?.focus(), 50);
    } else {
      setScanCode('');
      setStagingOrders([]);
      setReceiverId('');
      setScanError(null);
      setScanSuccess(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isCandidatePending = (o: QcHandoverCandidate) =>
    o.isPendingQc !== undefined ? o.isPendingQc : o.status === 'RECEIVED';

  const handleScanCrosscheck = (rawCode?: string) => {
    const code = (rawCode ?? scanCode).trim();
    setScanError(null);
    setScanSuccess(null);
    if (!code) return;

    const candidates = receivedOrders.filter(
      (o) =>
        o.rmaNumber.toLowerCase() === code.toLowerCase() ||
        o.trackingNumber.toLowerCase() === code.toLowerCase()
    );

    if (candidates.length === 0) {
      setScanError(
        `Kode "${code}" tidak ditemukan di daftar paket yang sudah serah terima kurir.`
      );
      scannerRef.current?.select();
      return;
    }

    const awbRmas = rmasOfAwb(candidates, code);
    if (awbRmas.length > 1) {
      setScanError(sharedAwbMessage(code, awbRmas));
      setScanCode('');
      scannerRef.current?.focus();
      return;
    }

    // Prioritaskan kedatangan yang masih menunggu handover ke QC dan belum masuk staging
    const matched =
      candidates.find(
        (c) => isCandidatePending(c) && !stagingOrders.some((s) => s.id === c.id)
      ) ||
      candidates.find((c) => isCandidatePending(c)) ||
      candidates[0];

    if (!isCandidatePending(matched)) {
      setScanError(
        `Paket ${matched.rmaNumber} sudah pernah di-handover ke tim QC (Status: ${matched.status}).`
      );
      setScanCode('');
      scannerRef.current?.focus();
      return;
    }

    if (stagingOrders.some((s) => s.id === matched.id)) {
      setScanError(`Paket ${matched.rmaNumber} sudah ada di daftar crosscheck ini.`);
      setScanCode('');
      scannerRef.current?.focus();
      return;
    }

    setStagingOrders((prev) => [matched, ...prev]);
    setScanSuccess(
      `✓ Crosscheck OK: ${matched.rmaNumber}${matched.shipmentType === 'SUPPLEMENTARY' ? ` (Susulan #${matched.shipmentSeq || 2})` : ''} (${koliLabel(matched)}) siap diserahkan ke QC.`
    );
    setScanCode('');
    setTimeout(() => scannerRef.current?.focus(), 20);
  };

  const leftBehind = missingBoxmates(stagingOrders, receivedOrders.filter(isCandidatePending));

  const handleSubmit = async () => {
    if (stagingOrders.length === 0 || !receiverId) return;
    const shipmentIds = stagingOrders
      .map((o) => o.shipmentId)
      .filter((id): id is string => Boolean(id));
    const orderIds = stagingOrders
      .filter((o) => !o.shipmentId)
      .map((o) => o.orderId || o.id);
    const handedIds = stagingOrders.map((o) => o.id);

    setIsSubmitting(true);
    setScanError(null);
    try {
      const res = await fetch('/api/inbound/handover-qc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shipmentIds, orderIds, receivedByQcId: receiverId }),
      });

      const json = await res.json();
      if (!res.ok) {
        setScanError(json.error || 'Gagal handover paket ke tim QC.');
        return;
      }

      onHandoverSuccess(
        handedIds,
        json.message || `${stagingOrders.length} paket berhasil diserahkan ke tim QC.`,
        json.manifest
      );
      onClose();
    } catch (err) {
      console.error(err);
      setScanError('Terjadi kesalahan jaringan saat handover ke tim QC.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
      <div className="bg-white rounded-lg border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-blue-50 border border-blue-200 flex items-center justify-center text-[#0A66C2]">
              <PackageCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Handover QC — Crosscheck Tembak Paket Fisik
              </h2>
              <p className="text-[11px] text-slate-500">
                Scan ulang fisik paket sebelum diserahkan secara sistem ke antrean tim QC.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
            aria-label="Tutup modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Scanner Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleScanCrosscheck();
            }}
            className="flex flex-col sm:flex-row gap-3 items-end"
          >
            <div className="flex-1 w-full">
              <Input
                ref={scannerRef}
                label="Tembak Barcode Kode RMA / No. Resi (AWB)"
                placeholder="Scan fisik paket lalu tekan Enter..."
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value)}
                isBarcodeScanner
                required
              />
            </div>
            <Button type="submit" variant="primary" size="md" className="h-9 gap-1.5 shrink-0">
              <Plus className="w-4 h-4" />
              <span>Verifikasi</span>
            </Button>
          </form>

          {scanError && (
            <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{scanError}</span>
            </div>
          )}

          {scanSuccess && (
            <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{scanSuccess}</span>
            </div>
          )}

          {leftBehind.length > 0 && (
            <p role="status" className="p-2.5 rounded bg-amber-50 border border-amber-200 text-xs text-amber-800">
              Satu box dengan paket di daftar, tetapi belum di-scan:{' '}
              <strong className="font-mono">{leftBehind.map((o) => o.rmaNumber).join(', ')}</strong>
            </p>
          )}

          {/* Staging Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                <Barcode className="w-4 h-4 text-[#0A66C2]" />
                Daftar Paket Terverifikasi Fisik
              </span>
              <span className="font-mono font-semibold text-[#0A66C2]">
                {stagingOrders.length} Paket
              </span>
            </div>

            {stagingOrders.length === 0 ? (
              <div className="text-center py-8 border-2 border-dashed border-slate-200 rounded-lg text-xs text-slate-400">
                Belum ada paket yang di-crosscheck. Tembak barcode RMA atau Resi di atas.
              </div>
            ) : (
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                      <th className="py-2 px-3">No.</th>
                      <th className="py-2 px-3">Kode RMA</th>
                      <th className="py-2 px-3">No. Resi (AWB)</th>
                      <th className="py-2 px-3 text-right">Koli</th>
                      <th className="py-2 px-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stagingOrders.map((ord, idx) => (
                      <tr key={ord.id} className="hover:bg-slate-50/60">
                        <td className="py-2 px-3 font-mono text-slate-400">{idx + 1}</td>
                        <td className="py-2 px-3 font-mono font-bold text-[#0A66C2]">
                          <span>{ord.rmaNumber}</span>
                          {ord.shipmentType === 'SUPPLEMENTARY' && (
                            <span className="ml-1.5 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                              SUSULAN #{ord.shipmentSeq || 2}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-800">
                          {ord.trackingNumber}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900">
                          {koliLabel(ord)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setStagingOrders((prev) => prev.filter((item) => item.id !== ord.id))
                            }
                            title="Hapus dari daftar crosscheck"
                            aria-label="Hapus dari daftar crosscheck"
                            className="p-1 rounded text-rose-500 hover:bg-rose-50 hover:text-rose-700 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 flex flex-wrap items-end justify-end gap-2 bg-slate-50">
          <div className="flex-1 min-w-[220px] space-y-1">
            <label htmlFor="qc-receiver" className="block text-xs font-semibold text-slate-700">
              Petugas QC penerima<span className="text-rose-500 ml-0.5">*</span>
            </label>
            <select
              id="qc-receiver"
              value={receiverId}
              onChange={(e) => setReceiverId(e.target.value)}
              className="w-full h-9 px-3 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]"
            >
              <option value="" disabled>
                {qcOfficers.length === 0 ? 'Belum ada petugas QC aktif' : 'Pilih petugas QC'}
              </option>
              {qcOfficers.map((o) => (
                <option key={o.id} value={o.id}>{o.name} ({o.presence})</option>
              ))}
            </select>
          </div>
          <Button variant="outline" size="md" onClick={onClose} disabled={isSubmitting}>
            Batal
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={handleSubmit}
            disabled={stagingOrders.length === 0 || !receiverId || isSubmitting}
            isLoading={isSubmitting}
            className="gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Serahkan ke Tim QC ({stagingOrders.length} Paket)</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
