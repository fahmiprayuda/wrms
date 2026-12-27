'use client';

import type { RmaStatus } from '@/types/domain';
import type { InboundManifestResult, LookupFeedback, QcRejectionCase } from '@/types/views';
import React, { useState, useRef, useEffect } from 'react';
import { ActionNotice, useCanPerform } from '@/components/ui/action-gate';
import { useUrlTab } from '@/lib/use-url-tab';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ScanBarcode,
  Search,
  Plus,
  RefreshCw,
  CheckCircle2,
  FileText,
  AlertCircle,
  Pencil,
  Trash2,
  Check,
  X,
  PackageCheck,
  PackageX,
  Send,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/badge';
import { SuratJalanDialog } from '@/components/surat-jalan/surat-jalan-dialog';
import { courierMismatch } from '@/lib/courier-match';
import { koliLabel, MAX_KOLI, MERGED_KOLI, MIN_KOLI } from '@/constants/koli';
import { assignBoxes, findKoliProblem, groupByAwb, isSameCode, koliProblem, withAwb } from '@/lib/shared-awb';
import { findScannedPackage } from '@/lib/inbound-session';
import { DuplicateScanDialog, type DuplicateScan } from './duplicate-scan-dialog';
import { HandoverQcModal, type QcOfficerOption } from './handover-qc-modal';
import { QcRejectionsTab } from './qc-rejections-tab';
import { RejectionAlertDialog } from './rejection-alert-dialog';
import type { RejectionAlert } from '@/lib/qc-rejection';
import { RepeatArrivalDialog, type RepeatArrival } from './repeat-arrival-dialog';

interface ReceivedOrderRecord {
  id: string;
  orderId?: string;
  shipmentId?: string | null;
  shipmentSeq?: number;
  shipmentType?: string;
  isPendingQc?: boolean;
  /** Punya kasus "Ditolak QC" yang masih terbuka. */
  isRejected?: boolean;
  rmaNumber: string;
  trackingNumber: string;
  courierName: string;
  koliCount: number;
  boxId?: string | null;
  boxIndex?: number | null;
  boxRmaCount?: number | null;
  status: string;
  handoverAt?: string | Date | null;
  qcHandoverAt?: string | Date | null;
  warehouseHandoverAt?: string | Date | null;
  handoverManifest?: {
    id: string;
    manifestNumber: string;
    logisticsPartner: string;
    driverName: string;
  } | null;
}

const SCAN_INPUT_CLASS = 'font-mono text-[#0A66C2] font-semibold tracking-wide';
const INBOUND_SESSION_STORAGE_KEY = 'wrms_inbound_handover_session_v1';

interface InboundClientViewProps {
  initialReceivedOrders: ReceivedOrderRecord[];
  qcOfficers: QcOfficerOption[];
  rejections: QcRejectionCase[];
  canResolveRejections: boolean;
}

export function InboundClientView({
  initialReceivedOrders,
  qcOfficers,
  rejections,
  canResolveRejections,
}: InboundClientViewProps) {
  const router = useRouter();
  const canReceive = useCanPerform('COURIER_RECEIPT');
  const canHandToQc = useCanPerform('HANDOVER_TO_QC');
  const [activeTab, setActiveTab] = useUrlTab('tab', ['handover', 'received_packages', 'qc_rejections'], 'handover');
  const [receivedOrders, setReceivedOrders] = useState<ReceivedOrderRecord[]>(initialReceivedOrders);
  // Setelah router.refresh(), data server menggantikan perubahan sementara di layar.
  const [syncedOrders, setSyncedOrders] = useState(initialReceivedOrders);
  if (syncedOrders !== initialReceivedOrders) {
    setSyncedOrders(initialReceivedOrders);
    setReceivedOrders(initialReceivedOrders);
  }

  // ─── Input References (Auto-focus Scanner Loop) ───
  const driverInputRef = useRef<HTMLInputElement>(null);
  const awbInputRef = useRef<HTMLInputElement>(null);
  const rmaInputRef = useRef<HTMLInputElement>(null);
  const koliInputRef = useRef<HTMLInputElement>(null);

  // ─── State Sesi Serah Terima Kurir ───
  const [logisticsPartner, setLogisticsPartner] = useState('Internal Express');
  const [driverName, setDriverName] = useState('');
  const [driverMissing, setDriverMissing] = useState(false);
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [notes, setNotes] = useState('');

  // Cell Tembak Barcode
  const [scanAwb, setScanAwb] = useState('');
  const [scanRma, setScanRma] = useState('');
  const [scanKoli, setScanKoli] = useState<number>(1);
  const [koliError, setKoliError] = useState<string | null>(null);
  const [rmaError, setRmaError] = useState<string | null>(null);
  const [lookupFeedback, setLookupFeedback] = useState<LookupFeedback | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lastScannedNotice, setLastScannedNotice] = useState<string | null>(null);

  // List of Scanned items in current session
  const [sessionItems, setSessionItems] = useState<
    Array<{
      rmaNumber: string;
      trackingNumber: string;
      koliCount: number;
      productName?: string;
      tradeType?: string;
      merchantName?: string | null;
      /** Ekspedisi di data master, hanya untuk kedatangan pertama. */
      masterCourier?: string | null;
      isSupplementary?: boolean;
      shipmentType?: 'SUPPLEMENTARY' | 'RETURN_FROM_SC' | 'RETURN_FROM_MP' | 'EXCHANGE_REPLACEMENT';
      supplementaryNotes?: string;
    }>
  >([]);

  const [repeatArrival, setRepeatArrival] = useState<RepeatArrival | null>(null);
  const [rejectionAlert, setRejectionAlert] = useState<{ rmaNumber: string; awb: string; alert: RejectionAlert } | null>(null);
  const [duplicateScan, setDuplicateScan] = useState<DuplicateScan | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [generatedManifest, setGeneratedManifest] = useState<{ id: string; manifestNumber: string } | null>(null);
  const hasHydratedSessionRef = useRef(false);

  // Pulihkan draft sesi meja serah terima dari localStorage saat halaman dimuat
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(INBOUND_SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.logisticsPartner === 'string' && parsed.logisticsPartner) {
          // eslint-disable-next-line react-hooks/set-state-in-effect -- draft localStorage hanya ada di browser, dipulihkan setelah mount
          setLogisticsPartner(parsed.logisticsPartner);
        }
        if (typeof parsed.driverName === 'string' && parsed.driverName) {
          setDriverName(parsed.driverName);
        }
        if (typeof parsed.vehiclePlate === 'string') {
          setVehiclePlate(parsed.vehiclePlate);
        }
        if (typeof parsed.notes === 'string') {
          setNotes(parsed.notes);
        }
        if (Array.isArray(parsed.sessionItems) && parsed.sessionItems.length > 0) {
          setSessionItems(groupByAwb(parsed.sessionItems));
          setLastScannedNotice(
            `✓ Draft sesi sebelumnya dipulihkan (${parsed.sessionItems.length} paket).`
          );
        }
      }
    } catch (err) {
      console.error('Gagal memulihkan draft sesi inbound:', err);
    } finally {
      hasHydratedSessionRef.current = true;
    }
  }, []);

  // Simpan otomatis setiap perubahan draft sesi ke localStorage agar aman saat refresh / lost connect
  useEffect(() => {
    if (!hasHydratedSessionRef.current) return;
    try {
      if (sessionItems.length === 0) {
        window.localStorage.removeItem(INBOUND_SESSION_STORAGE_KEY);
      } else {
        window.localStorage.setItem(
          INBOUND_SESSION_STORAGE_KEY,
          JSON.stringify({
            logisticsPartner,
            driverName,
            vehiclePlate,
            notes,
            sessionItems,
          })
        );
      }
    } catch (err) {
      console.error('Gagal menyimpan draft sesi inbound:', err);
    }
  }, [logisticsPartner, driverName, vehiclePlate, notes, sessionItems]);

  const handleClearSessionDraft = () => {
    if (sessionItems.length === 0) return;
    if (!window.confirm(`Hapus semua ${sessionItems.length} paket dari daftar sesi ini?`)) {
      return;
    }
    setSessionItems([]);
    setEditingIndex(null);
    setLastScannedNotice(null);
    try {
      window.localStorage.removeItem(INBOUND_SESSION_STORAGE_KEY);
    } catch {
      // ignore storage error
    }
  };

  // Inline edit state untuk baris di tabel sesi
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editRma, setEditRma] = useState('');
  const [editAwb, setEditAwb] = useState('');
  const [editKoli, setEditKoli] = useState<number>(1);

  const startEditingItem = (idx: number) => {
    const target = sessionItems[idx];
    if (!target) return;
    setEditingIndex(idx);
    setEditRma(target.rmaNumber);
    setEditAwb(target.trackingNumber);
    setEditKoli(target.koliCount);
  };

  const saveEditingItem = (idx: number) => {
    const cleanRma = editRma.trim();
    const cleanAwb = editAwb.trim();
    if (!cleanRma || !cleanAwb) {
      alert('Kode RMA dan No. Resi (AWB) tidak boleh kosong.');
      return;
    }
    const problem = koliProblem(
      { rmaNumber: cleanRma, trackingNumber: cleanAwb, koliCount: editKoli },
      sessionItems.filter((_, i) => i !== idx)
    );
    if (problem) {
      alert(problem);
      return;
    }
    const isDuplicate = sessionItems.some(
      (it, i) => i !== idx && it.rmaNumber.toLowerCase() === cleanRma.toLowerCase()
    );
    if (isDuplicate) {
      alert(`Paket dengan RMA ${cleanRma} sudah ada di daftar sesi ini.`);
      return;
    }

    setSessionItems((prev) =>
      groupByAwb(
        prev.map((it, i) =>
          i === idx
            ? {
              ...it,
              masterCourier: cleanRma === it.rmaNumber ? it.masterCourier : null,
              rmaNumber: cleanRma,
              trackingNumber: cleanAwb,
              koliCount: editKoli,
            }
            : it
        )
      )
    );
    setEditingIndex(null);
  };

  const cancelEditingItem = () => {
    setEditingIndex(null);
  };

  // ─── State Tab Paket Diterima (Modal Handover ke QC) ───
  const [isHandoverQcModalOpen, setIsHandoverQcModalOpen] = useState(false);
  const [receivedSearch, setReceivedSearch] = useState('');
  const [handoverQcNotice, setHandoverQcNotice] = useState<string | null>(null);

  const handleHandoverQcSuccess = (
    handedOverIds: string[],
    message: string,
    manifest?: { id: string; manifestNumber: string; createdAt: string }
  ) => {
    const handoverTimestamp = manifest?.createdAt || new Date().toISOString();
    setReceivedOrders((prev) =>
      prev.map((ord) =>
        handedOverIds.includes(ord.id)
          ? {
            ...ord,
            isPendingQc: false,
            status: ord.status === 'RECEIVED' ? 'UNDER_INSPECTION' : ord.status,
            qcHandoverAt: handoverTimestamp,
          }
          : ord
      )
    );
    setHandoverQcNotice(message);
    router.refresh();
  };

  // Data kurir diisi dulu; kalau sudah ada (termasuk dari draft), langsung siap scan AWB.
  const focusNextInput = () =>
    setTimeout(() => {
      const driver = driverInputRef.current;
      (driver && !driver.value.trim() ? driver : awbInputRef.current)?.focus();
    }, 30);

  useEffect(() => {
    if (activeTab !== 'handover') return;
    const timer = focusNextInput();
    return () => clearTimeout(timer);
  }, [activeTab]);

  // Fungsi Lookup Database Master
  const performLookup = async (codeToLookup: string) => {
    const clean = codeToLookup.trim();
    if (!clean) return null;

    setIsLookingUp(true);
    try {
      const res = await fetch(`/api/inbound/lookup?code=${encodeURIComponent(clean)}`);
      const json = await res.json();
      if (json.data) {
        setLookupFeedback(json.data);
        return json.data;
      } else {
        setLookupFeedback({ notFound: true, query: clean });
        return null;
      }
    } catch (err) {
      console.error(err);
      return null;
    } finally {
      setIsLookingUp(false);
    }
  };

  const resetScanForm = () => {
    setScanAwb('');
    setScanRma('');
    setScanKoli(1);
    setKoliError(null);
    setRmaError(null);
    setLookupFeedback(null);
  };

  /** RMA berikutnya pada AWB yang sama dianggap satu box, kecuali petugas mengisi koli sendiri. */
  const goToKoli = (awb: string) => {
    setScanKoli(withAwb(sessionItems, awb).length > 0 ? MERGED_KOLI : 1);
    setKoliError(null);
    setTimeout(() => {
      koliInputRef.current?.focus();
      koliInputRef.current?.select();
    }, 30);
  };

  /** Lanjut ke koli, kecuali RMA punya kasus "Ditolak QC" yang perlu dibaca petugas dulu. */
  const confirmRma = (rmaNumber: string, awb: string, alert?: RejectionAlert | null) => {
    if (alert) setRejectionAlert({ rmaNumber, awb, alert });
    else goToKoli(awb);
  };

  /** Tampilkan peringatan bila RMA sudah ada di daftar sesi. */
  const warnIfScanned = (rma: string) => {
    const existing = findScannedPackage(assignBoxes(sessionItems), rma);
    if (!existing) return false;
    // AWB dipertahankan untuk RMA berikutnya, kecuali yang di-scan di kolom AWB ternyata kode RMA.
    const awb = isSameCode(scanAwb, rma) ? '' : scanAwb;
    resetScanForm();
    setScanAwb(awb);
    setLastScannedNotice(null);
    setDuplicateScan(existing);
    return true;
  };

  // 1. Scanner Handler: AWB Input (Tembak Resi -> Enter)
  const handleAwbKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = scanAwb.trim();
      if (!val || warnIfScanned(val)) return;

      const matched = await performLookup(val);
      setRmaError(null);
      const rma = matched?.rmaNumber;
      if (rma && withAwb(sessionItems, val).length === 0 && !findScannedPackage(sessionItems, rma)) {
        setScanRma(rma);
        confirmRma(rma, val, matched.rejectionAlert);
        return;
      }
      // AWB bisa berisi RMA lain, jadi RMA-nya harus di-scan sendiri.
      if (rma) setLookupFeedback(null);
      setScanRma('');
      setTimeout(() => rmaInputRef.current?.focus(), 30);
    }
  };

  // 2. Scanner Handler: RMA Input (Tembak RMA -> Enter)
  const handleRmaKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = scanRma.trim();
      if (!val || warnIfScanned(val)) return;

      const matched = await performLookup(val);
      const isAwb = isSameCode(val, scanAwb) || (matched && !isSameCode(matched.rmaNumber ?? '', val));
      if (isAwb) {
        setLookupFeedback(null);
        setScanRma('');
        setRmaError('Itu No. Resi. Scan Kode RMA.');
        return;
      }
      const awb = scanAwb.trim() || matched?.trackingNumber || '';
      setScanAwb(awb);
      confirmRma(val, awb, matched?.rejectionAlert);
    }
  };

  // 3. Scanner Handler: Koli Input (Enter -> Add & Reset cursor ke AWB)
  const handleKoliKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddScannedItem();
    }
  };

  const finalizeAddScannedItem = (payload: {
    rmaNumber: string;
    trackingNumber: string;
    koliCount: number;
    productName: string;
    tradeType: string;
    merchantName?: string | null;
    masterCourier?: string | null;
    isSupplementary: boolean;
    shipmentType?: 'SUPPLEMENTARY' | 'RETURN_FROM_SC' | 'RETURN_FROM_MP' | 'EXCHANGE_REPLACEMENT';
    supplementaryNotes: string;
  }) => {
    setSessionItems((prev) => groupByAwb([...prev, payload]));
    const label = koliLabel(assignBoxes([...sessionItems, payload]).at(-1)!);

    const labelMap: Record<string, string> = {
      SUPPLEMENTARY: 'Paket Susulan',
      RETURN_FROM_SC: 'Balikan Service Center',
      RETURN_FROM_MP: 'Balikan Gagal Kirim MP',
      EXCHANGE_REPLACEMENT: 'Pengganti Tukar Guling',
    };

    setLastScannedNotice(
      payload.isSupplementary
        ? `✓ ${labelMap[payload.shipmentType || 'SUPPLEMENTARY']} ${payload.rmaNumber} (${label}) ditambahkan!`
        : `✓ Paket ${payload.rmaNumber} (${label}) berhasil ditambahkan!`
    );

    resetScanForm();
    setTimeout(() => {
      awbInputRef.current?.focus();
    }, 30);
  };

  // Tambahkan paket ke antrean serah terima sesi kurir & Auto-reset pointer ke AWB
  const handleAddScannedItem = (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const rma = scanRma.trim() || lookupFeedback?.rmaNumber || '';
    const awb = scanAwb.trim() || lookupFeedback?.trackingNumber || '';

    if (!awb || !rma) {
      alert('No. Resi (AWB) dan Kode RMA wajib diisi.');
      if (!awb) {
        awbInputRef.current?.focus();
      } else {
        rmaInputRef.current?.focus();
      }
      return;
    }

    // Cek duplikasi di sesi sekarang
    if (warnIfScanned(rma)) return;

    const problem = koliProblem({ rmaNumber: rma, trackingNumber: awb, koliCount: scanKoli }, sessionItems);
    if (problem) {
      setKoliError(problem);
      koliInputRef.current?.focus();
      koliInputRef.current?.select();
      return;
    }

    const addedKoli = scanKoli;
    // Hasil pencarian hanya dipakai bila memang milik RMA ini.
    const info = lookupFeedback?.rmaNumber && isSameCode(lookupFeedback.rmaNumber, rma) ? lookupFeedback : null;
    const productName = info?.returnItems?.[0]?.productName || 'Barang Retur Terdaftar';
    const tradeType = info?.tradeType || 'TD';
    const merchantName = info?.returnItems?.[0]?.merchantName;

    // Cek apakah RMA sudah pernah diterima sebelumnya di gudang (Susulan / Balikan SC / Balikan MP)
    if (info?.isAlreadyInWarehouse) {
      const ctx = info.suggestedReturnContext;
      const { boxIndex, boxRmaCount } = assignBoxes([
        ...sessionItems,
        { rmaNumber: rma, trackingNumber: awb, koliCount: addedKoli },
      ]).at(-1)!;
      setRepeatArrival({
        boxIndex,
        boxRmaCount,
        rmaNumber: rma,
        trackingNumber: awb,
        koliCount: addedKoli,
        productName,
        tradeType,
        merchantName,
        alertTitle: ctx?.alertTitle || 'RMA Sudah Pernah Diterima Sebelumnya',
        alertDescription:
          ctx?.alertDescription ||
          `Paket ${rma} sudah tercatat di gudang. Pilih jenis kedatangan ulang ini.`,
        suggestedType: ctx?.suggestedShipmentType || 'SUPPLEMENTARY',
      });
      return;
    }

    finalizeAddScannedItem({
      rmaNumber: rma,
      trackingNumber: awb,
      koliCount: addedKoli,
      productName,
      tradeType,
      merchantName,
      masterCourier: info?.courierName,
      isSupplementary: false,
      supplementaryNotes: '',
    });
  };

  // Selesaikan Sesi Serah Terima & Cetak Bukti Manifest
  const handleFinalizeHandover = async () => {
    if (sessionItems.length === 0) {
      alert('Belum ada paket yang ditembak barcode.');
      return;
    }

    const koliIssue = findKoliProblem(sessionItems);
    if (koliIssue) {
      alert(koliIssue);
      return;
    }

    if (!driverName.trim()) {
      setDriverMissing(true);
      driverInputRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/inbound/handover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          logisticsPartner,
          driverName,
          vehiclePlate,
          notes,
          scannedItems: sessionItems.map((it) => ({
            rmaNumber: it.rmaNumber,
            trackingNumber: it.trackingNumber,
            koliCount: it.koliCount,
            isSupplementary: Boolean(it.isSupplementary),
            shipmentType: it.shipmentType,
            supplementaryNotes: it.supplementaryNotes || '',
          })),
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        alert(json.error || 'Gagal menyimpan serah terima.');
        return;
      }

      // Sukses: Buka modal cetak bukti manifest & tambahkan ke daftar paket diterima
      setGeneratedManifest(json.data);
      const sourceShipments =
        json.data.returnShipments && Array.isArray(json.data.returnShipments)
          ? json.data.returnShipments.map((rs: InboundManifestResult['returnShipments'][number]) => ({
            id: rs.id,
            orderId: rs.returnOrderId,
            shipmentId: rs.id,
            shipmentSeq: rs.shipmentSeq,
            shipmentType: rs.shipmentType,
            isPendingQc: !rs.qcHandoverAt,
            rmaNumber: rs.returnOrder?.rmaNumber || '—',
            trackingNumber: rs.trackingNumber,
            courierName: rs.courierName || json.data.logisticsPartner,
            koliCount: rs.koliCount,
            boxId: rs.boxId,
            boxIndex: rs.boxIndex,
            boxRmaCount: rs.boxRmaCount,
            status: rs.qcHandoverAt
              ? rs.returnOrder?.status || 'UNDER_INSPECTION'
              : 'RECEIVED',
            handoverAt: rs.handoverAt || json.data.createdAt,
            qcHandoverAt: rs.qcHandoverAt || null,
            handoverManifest: {
              id: json.data.id,
              manifestNumber: json.data.manifestNumber,
              logisticsPartner: json.data.logisticsPartner,
              driverName: json.data.driverName,
            },
          }))
          : (json.data.returnOrders || []).map((ro: InboundManifestResult['returnOrders'][number]) => ({
            id: ro.id,
            orderId: ro.id,
            shipmentId: null,
            shipmentSeq: 1,
            shipmentType: 'MAIN',
            isPendingQc: !ro.qcHandoverAt && (ro.status || 'RECEIVED') === 'RECEIVED',
            rmaNumber: ro.rmaNumber,
            trackingNumber: ro.trackingNumber,
            courierName: ro.courierName || json.data.logisticsPartner,
            koliCount: ro.koliCount,
            status: ro.status || 'RECEIVED',
            handoverAt: ro.handoverAt || json.data.createdAt,
            qcHandoverAt: ro.qcHandoverAt || null,
            handoverManifest: {
              id: json.data.id,
              manifestNumber: json.data.manifestNumber,
              logisticsPartner: json.data.logisticsPartner,
              driverName: json.data.driverName,
            },
          }));

      if (sourceShipments.length > 0) {
        setReceivedOrders((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const merged = [
            ...sourceShipments.filter((n: ReceivedOrderRecord) => !existingIds.has(n.id)),
            ...prev,
          ];
          return merged;
        });
      }
      setSessionItems([]);
      setDriverName('');
      setVehiclePlate('');
      setNotes('');
      setLastScannedNotice(null);
      try {
        window.localStorage.removeItem(INBOUND_SESSION_STORAGE_KEY);
      } catch {
        // ignore storage error
      }
      router.refresh();
    } catch (err) {
      console.error(err);
      alert('Terjadi kesalahan saat submit serah terima.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Kedatangan ulang wajar memakai ekspedisi lain, jadi tidak diperingatkan.
  const scanMismatch = lookupFeedback?.isAlreadyInWarehouse
    ? null
    : courierMismatch(logisticsPartner, lookupFeedback?.courierName);

  const sessionBoxes = assignBoxes(sessionItems);

  // Total koli di sesi kurir saat ini
  const currentTotalKoli = sessionItems.reduce((acc, it) => acc + it.koliCount, 0);

  // Filtering Paket Diterima (Hanya paket yang belum diserahkan ke QC)
  const isEntryPendingQc = (o: ReceivedOrderRecord) =>
    o.isPendingQc !== undefined ? o.isPendingQc : o.status === 'RECEIVED';
  const pendingQcOrders = groupByAwb(receivedOrders.filter(isEntryPendingQc));
  const pendingQcCount = pendingQcOrders.length;
  const openRejectionCount = rejections.filter((r) => r.status === 'OPEN').length;
  const filteredReceivedOrders = pendingQcOrders.filter((o) => {
    const q = receivedSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      o.rmaNumber.toLowerCase().includes(q) ||
      o.trackingNumber.toLowerCase().includes(q) ||
      o.courierName.toLowerCase().includes(q) ||
      (o.handoverManifest?.manifestNumber.toLowerCase().includes(q) ?? false)
    );
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner Navigation Tabs */}
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Inbound & Serah Terima Kurir
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Scan paket dari kurir, lalu terbitkan manifest.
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

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 border-b border-slate-200 pt-2">
          <button
            type="button"
            onClick={() => setActiveTab('handover')}
            className={`pb-2.5 px-3 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 ${activeTab === 'handover'
              ? 'border-[#0A66C2] text-[#0A66C2]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
          >
            <ScanBarcode className="w-4 h-4" />
            <span>Serah Terima Barang</span>
            {sessionItems.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#0A66C2] text-white text-[10px] font-mono">
                {sessionItems.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('received_packages')}
            className={`pb-2.5 px-3 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 ${activeTab === 'received_packages'
              ? 'border-[#0A66C2] text-[#0A66C2]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
          >
            <PackageCheck className="w-4 h-4" />
            <span>Paket Diterima (Serah ke QC)</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${pendingQcCount > 0
                ? 'bg-amber-100 text-amber-800 font-semibold'
                : 'bg-slate-100 text-slate-700'
                }`}
            >
              {pendingQcCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('qc_rejections')}
            className={`pb-2.5 px-3 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 ${activeTab === 'qc_rejections'
              ? 'border-[#0A66C2] text-[#0A66C2]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
          >
            <PackageX className="w-4 h-4" />
            <span>Ditolak QC</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${openRejectionCount > 0
                ? 'bg-rose-100 text-rose-700 font-semibold'
                : 'bg-slate-100 text-slate-700'
                }`}
            >
              {openRejectionCount}
            </span>
          </button>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* TAB 1: Sesi Serah Terima Kurir                                  */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      {activeTab === 'handover' && (
        <fieldset disabled={!canReceive} className="min-w-0 space-y-6">
          <ActionNotice action="COURIER_RECEIPT" />
          {/* Data kurir dan scan paket */}
          <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <div className="min-h-[22px] flex items-center">
                  <label htmlFor="logistics-partner" className="block text-xs font-semibold text-slate-700">
                    Logistik<span className="text-rose-500 ml-0.5">*</span>
                  </label>
                </div>
                <select
                  id="logistics-partner"
                  value={logisticsPartner}
                  onChange={(e) => setLogisticsPartner(e.target.value)}
                  required
                  className="w-full h-9 px-3 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]"
                >
                  <option value="Internal Express">Internal Express (INX)</option>
                  <option value="JNE Express">JNE Express</option>
                  <option value="SiCepat">SiCepat</option>
                  <option value="J&T Express">J&T Express</option>
                  <option value="Anteraja">Anteraja</option>
                  <option value="Lainnya">Lainnya / Driver Khusus</option>
                </select>
              </div>

              <Input
                ref={driverInputRef}
                label="Nama Kurir"
                value={driverName}
                onChange={(e) => {
                  setDriverName(e.target.value);
                  setDriverMissing(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') focusNextInput();
                }}
                error={driverMissing ? 'Nama Kurir wajib diisi sebelum manifest terbit.' : undefined}
                required
              />

              <Input
                label="No. Polisi (opsional)"
                value={vehiclePlate}
                onChange={(e) => setVehiclePlate(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') focusNextInput();
                }}
              />
            </div>

            <form noValidate onSubmit={handleAddScannedItem} className="space-y-3 pt-4 border-t border-slate-100">
              {/* Perfectly Aligned Input Row */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                {/* Input AWB */}
                <div className="sm:col-span-5">
                  <Input
                    ref={awbInputRef}
                    label="No. Resi (AWB)"
                    placeholder="Scan AWB"
                    value={scanAwb}
                    onChange={(e) => setScanAwb(e.target.value)}
                    onKeyDown={handleAwbKeyDown}
                    className={SCAN_INPUT_CLASS}
                    required
                  />
                </div>

                {/* Input RMA */}
                <div className="sm:col-span-4">
                  <Input
                    ref={rmaInputRef}
                    label="Kode RMA"
                    placeholder="Scan RMA"
                    value={scanRma}
                    onChange={(e) => {
                      setScanRma(e.target.value);
                      setRmaError(null);
                    }}
                    error={rmaError ?? undefined}
                    onKeyDown={handleRmaKeyDown}
                    className={SCAN_INPUT_CLASS}
                    required
                  />
                </div>

                {/* Input Koli */}
                <div className="sm:col-span-2">
                  <Input
                    ref={koliInputRef}
                    label="Koli"
                    type="number"
                    min={withAwb(sessionItems, scanAwb).length > 0 ? MERGED_KOLI : MIN_KOLI}
                    max={MAX_KOLI}
                    value={scanKoli}
                    onChange={(e) => {
                      setScanKoli(Math.max(0, parseInt(e.target.value) || 0));
                      setKoliError(null);
                    }}
                    onKeyDown={handleKoliKeyDown}
                    error={koliError ?? undefined}
                    hint={scanKoli === MERGED_KOLI ? 'Satu box dengan RMA sebelumnya' : undefined}
                    required
                  />
                </div>

                {/* Tombol Add (Tepat Sejajar) */}
                <div className="sm:col-span-1 sm:pt-7">
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    className="w-full h-9 flex items-center justify-center font-bold"
                    title="Tambah paket"
                    aria-label="Tambah paket"
                  >
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              {lastScannedNotice && (
                <p role="status" className="text-xs text-emerald-700 font-semibold">{lastScannedNotice}</p>
              )}

              {/* Real-time Match Feedback */}
              {isLookingUp && (
                <div className="text-xs text-[#0A66C2] font-mono flex items-center gap-1.5 animate-pulse">
                  <span>Mencocokkan dengan data master...</span>
                </div>
              )}

              {lookupFeedback?.rmaNumbers && (
                <p role="status" className="text-xs font-medium text-amber-800">
                  AWB ini berisi {lookupFeedback.rmaNumbers.length} RMA ({lookupFeedback.rmaNumbers.join(', ')}). Scan Kode RMA satu per satu.
                </p>
              )}

              {lookupFeedback?.rmaNumber && (
                <p className="text-xs text-slate-600">
                  ✓ Cocok dengan data master:{' '}
                  <strong className="font-mono text-[#0A66C2]">{lookupFeedback.rmaNumber}</strong> · {lookupFeedback.courierName}
                  {scanMismatch && (
                    <span className="ml-1.5 font-semibold text-amber-700">
                      (Logistik yang dipilih: {logisticsPartner})
                    </span>
                  )}
                </p>
              )}

              {scanAwb && !scanRma && !lookupFeedback?.rmaNumbers && withAwb(sessionItems, scanAwb).length > 0 && (
                <p role="status" className="text-xs font-medium text-amber-800">
                  AWB ini sudah ada di daftar. Scan Kode RMA berikutnya.
                </p>
              )}

              {lookupFeedback?.notFound && (
                <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Kode <strong>&quot;{lookupFeedback.query}&quot;</strong> tidak ada di data master, tetapi tetap bisa diterima.</span>
                </div>
              )}
            </form>
          </div>

          {/* Staging Table Paket yang Diserahterimakan pada Sesi Ini */}
          <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900">Daftar Paket</h3>

              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-xs text-slate-600">
                  <strong className="text-slate-900">{sessionItems.length}</strong> paket ·{' '}
                  <strong className="text-slate-900">{currentTotalKoli}</strong> koli
                </span>

                {sessionItems.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    onClick={handleClearSessionDraft}
                    disabled={isSubmitting}
                    className="gap-1.5 text-rose-600 border-rose-200 hover:bg-rose-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Kosongkan Sesi</span>
                  </Button>
                )}

                <Button
                  variant="primary"
                  size="md"
                  onClick={handleFinalizeHandover}
                  disabled={sessionItems.length === 0 || isSubmitting}
                  isLoading={isSubmitting}
                  className="gap-1.5"
                >
                  <FileText className="w-4 h-4" />
                  <span>Selesai & Terbitkan Manifest</span>
                </Button>
              </div>
            </div>

            {sessionItems.length === 0 ? (
              <p className="text-center py-8 border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
                Belum ada paket yang di-scan.
              </p>
            ) : (
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                      <th className="py-2.5 px-3">No.</th>
                      <th className="py-2.5 px-3">No. Resi (AWB)</th>
                      <th className="py-2.5 px-3">Kode RMA</th>
                      <th className="py-2.5 px-3 text-right">Koli Fisik</th>
                      <th className="py-2.5 px-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-sans">
                    {sessionItems.map((item, idx) => {
                      const isEditing = editingIndex === idx;
                      return (
                        <tr key={`${item.rmaNumber}-${idx}`} className="hover:bg-slate-50/50">
                          <td className="py-2.5 px-3 font-mono text-slate-400">{idx + 1}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-800">
                            {isEditing ? (
                              <input
                                type="text"
                                required
                                value={editAwb}
                                onChange={(e) => setEditAwb(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') saveEditingItem(idx);
                                  if (e.key === 'Escape') cancelEditingItem();
                                }}
                                className="w-36 px-2 py-1 text-xs font-mono border border-[#0A66C2] rounded bg-white text-slate-900 focus:outline-none"
                              />
                            ) : (
                              <>
                                {item.trackingNumber}
                                {courierMismatch(logisticsPartner, item.masterCourier) && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-[10px] font-sans font-semibold text-amber-800">
                                    Data master: {item.masterCourier}
                                  </span>
                                )}
                              </>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-[#0A66C2]">
                            {isEditing ? (
                              <input
                                type="text"
                                required
                                value={editRma}
                                onChange={(e) => setEditRma(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') saveEditingItem(idx);
                                  if (e.key === 'Escape') cancelEditingItem();
                                }}
                                className="w-32 px-2 py-1 text-xs font-mono border border-[#0A66C2] rounded bg-white text-slate-900 focus:outline-none"
                              />
                            ) : (
                              <span className="inline-flex items-center gap-1.5">
                                <span>{item.rmaNumber}</span>
                                {item.isSupplementary && (
                                  <span
                                    className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${item.shipmentType === 'RETURN_FROM_SC'
                                        ? 'bg-purple-100 text-purple-800 border-purple-200'
                                        : item.shipmentType === 'RETURN_FROM_MP'
                                          ? 'bg-rose-100 text-rose-800 border-rose-200'
                                          : 'bg-amber-100 text-amber-800 border-amber-200'
                                      }`}
                                  >
                                    {item.shipmentType === 'RETURN_FROM_SC'
                                      ? 'BALIKAN SC'
                                      : item.shipmentType === 'RETURN_FROM_MP'
                                        ? 'BALIKAN MP'
                                        : 'SUSULAN'}
                                  </span>
                                )}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900">
                            {isEditing ? (
                              <input
                                type="number"
                                min={MERGED_KOLI}
                                max={MAX_KOLI}
                                required
                                value={editKoli}
                                onChange={(e) => setEditKoli(Math.max(0, parseInt(e.target.value) || 0))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') saveEditingItem(idx);
                                  if (e.key === 'Escape') cancelEditingItem();
                                }}
                                className="w-16 px-2 py-1 text-xs font-mono text-right border border-[#0A66C2] rounded bg-white text-slate-900 focus:outline-none"
                              />
                            ) : (
                              <span className={koliProblem(item, sessionItems) ? 'text-rose-700' : undefined}>
                                {koliProblem(item, sessionItems) ? 'Isi koli' : koliLabel(sessionBoxes[idx])}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => saveEditingItem(idx)}
                                    title="Simpan perubahan"
                                    aria-label="Simpan perubahan"
                                    className="p-1.5 rounded text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 transition-colors"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={cancelEditingItem}
                                    title="Batal edit"
                                    aria-label="Batal edit"
                                    className="p-1.5 rounded text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEditingItem(idx)}
                                    title="Edit paket"
                                    aria-label="Edit paket"
                                    className="p-1.5 rounded text-slate-500 hover:bg-blue-50 hover:text-[#0A66C2] transition-colors"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (editingIndex === idx) setEditingIndex(null);
                                      setSessionItems((prev) => prev.filter((_, i) => i !== idx));
                                    }}
                                    title="Hapus paket"
                                    aria-label="Hapus paket"
                                    className="p-1.5 rounded text-rose-500 hover:bg-rose-50 hover:text-rose-700 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </fieldset>
      )}

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* TAB 2: Paket Diterima (Monitoring & Tombol Modal Handover QC)   */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      {activeTab === 'received_packages' && (
        <div className="space-y-4">
          <ActionNotice action="HANDOVER_TO_QC" />
          {handoverQcNotice && (
            <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{handoverQcNotice}</span>
            </div>
          )}

          {/* Tabel Monitoring Paket Diterima */}
          <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/50">
              <div className="flex flex-wrap items-center gap-2.5 flex-1">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Cari Kode RMA, No. Resi (AWB), No. Manifest..."
                    value={receivedSearch}
                    onChange={(e) => setReceivedSearch(e.target.value)}
                    className="w-full h-9 pl-9 pr-3 bg-white border border-slate-300 rounded-md text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#0A66C2]"
                  />
                </div>

              </div>

              <Button
                variant="primary"
                size="md"
                onClick={() => setIsHandoverQcModalOpen(true)}
                disabled={!canHandToQc || pendingQcCount === 0}
                className="gap-1.5 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Handover QC</span>
              </Button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600 font-semibold bg-slate-50/80">
                    <th className="py-3 px-4">KODE RMA</th>
                    <th className="py-3 px-4">NO. RESI (AWB)</th>
                    <th className="py-3 px-4">KOLI</th>
                    <th className="py-3 px-4">WAKTU SERAH TERIMA</th>
                    <th className="py-3 px-4">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-sans">
                  {filteredReceivedOrders.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-400">
                        Semua paket sudah diserahkan ke Tim QC atau tidak ada paket yang cocok dengan pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredReceivedOrders.map((order) => (
                      <tr key={order.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-sm text-[#0A66C2] whitespace-nowrap">
                          <Link
                            href={`/rma/${encodeURIComponent(order.rmaNumber)}`}
                            className="hover:underline"
                          >
                            {order.rmaNumber}
                          </Link>
                          {order.shipmentType && order.shipmentType !== 'MAIN' && (
                            <span
                              className={`ml-1.5 px-1.5 py-0.2 rounded text-[10px] font-semibold border ${order.shipmentType === 'RETURN_FROM_SC'
                                  ? 'bg-purple-100 text-purple-800 border-purple-200'
                                  : order.shipmentType === 'RETURN_FROM_MP'
                                    ? 'bg-rose-100 text-rose-800 border-rose-200'
                                    : 'bg-amber-100 text-amber-800 border-amber-200'
                                }`}
                            >
                              {order.shipmentType === 'RETURN_FROM_SC'
                                ? `BALIKAN SC #${order.shipmentSeq || 2}`
                                : order.shipmentType === 'RETURN_FROM_MP'
                                  ? `BALIKAN MP #${order.shipmentSeq || 2}`
                                  : `SUSULAN #${order.shipmentSeq || 2}`}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-800 whitespace-nowrap">
                          {order.trackingNumber}
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {koliLabel(order)}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {order.handoverAt
                            ? new Date(order.handoverAt).toLocaleString('id-ID', {
                              day: '2-digit',
                              month: 'long',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                            : '—'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusBadge status={order.status as RmaStatus} />
                          {order.isRejected && (
                            <span className="ml-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200">
                              Ditolak QC
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'qc_rejections' && <QcRejectionsTab cases={rejections} canResolve={canResolveRejections} />}

      {/* Modal Handover QC (Crosscheck Tembak Paket) */}
      <HandoverQcModal
        isOpen={isHandoverQcModalOpen}
        onClose={() => setIsHandoverQcModalOpen(false)}
        receivedOrders={receivedOrders}
        qcOfficers={qcOfficers}
        onHandoverSuccess={handleHandoverQcSuccess}
      />

      {/* Modal Bukti Serah Terima Resmi */}
      <SuratJalanDialog type="kurir-inbound" manifest={generatedManifest} onClose={() => { setGeneratedManifest(null); focusNextInput(); }} />

      {rejectionAlert && (
        <RejectionAlertDialog
          rmaNumber={rejectionAlert.rmaNumber}
          alert={rejectionAlert.alert}
          onCancel={() => {
            setRejectionAlert(null);
            resetScanForm();
            focusNextInput();
          }}
          onContinue={() => {
            const { awb } = rejectionAlert;
            setRejectionAlert(null);
            goToKoli(awb);
          }}
        />
      )}

      {duplicateScan && (
        <DuplicateScanDialog
          duplicate={duplicateScan}
          onClose={() => {
            setDuplicateScan(null);
            setTimeout(() => (awbInputRef.current?.value ? rmaInputRef : awbInputRef).current?.focus(), 30);
          }}
        />
      )}

      {/* Pop-up Alert Deteksi Kedatangan Ulang (Susulan / Balikan SC / Balikan MP) */}
      {repeatArrival && (
        <RepeatArrivalDialog
          arrival={repeatArrival}
          onCancel={() => {
            setRepeatArrival(null);
            setTimeout(() => awbInputRef.current?.focus(), 30);
          }}
          onConfirm={(shipmentType, supplementaryNotes) => {
            const { rmaNumber, trackingNumber, koliCount, productName, tradeType, merchantName } = repeatArrival;
            setRepeatArrival(null);
            finalizeAddScannedItem({
              rmaNumber,
              trackingNumber,
              koliCount,
              productName,
              tradeType,
              merchantName,
              isSupplementary: true,
              shipmentType,
              supplementaryNotes,
            });
          }}
        />
      )}
    </div>
  );
}
