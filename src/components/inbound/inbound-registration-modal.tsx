'use client';

import { errorMessage } from '@/lib/error-message';
import React, { useState } from 'react';
import { X, ScanBarcode, ArrowRight, Sparkles, Package, Truck, } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { detectCourierFromAwb } from '@/services/inbound-service';

interface BinOption {
  id: string;
  code: string;
  label: string;
  capacity: number;
  currentOccupancy: number;
}

interface InboundModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  bins: BinOption[];
}

export function InboundRegistrationModal({
  isOpen,
  onClose,
  onSuccess,
  bins,
}: InboundModalProps) {
  const [trackingNumber, setTrackingNumber] = useState('');
  const [courierName, setCourierName] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderContact, setSenderContact] = useState('');
  const [notes] = useState('');

  // Item states
  const [sku, setSku] = useState('');
  const [productName, setProductName] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [ownershipType, setOwnershipType] = useState<'FIRST_PARTY' | 'MERCHANT' | 'FBB'>('FIRST_PARTY');
  const [merchantName, setMerchantName] = useState('');
  const [conditionNotes, setConditionNotes] = useState('');
  const [stagingBinId, setStagingBinId] = useState(bins[0]?.id || '');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  // Auto detect courier on AWB change
  const handleAwbChange = (val: string) => {
    setTrackingNumber(val);
    if (val.trim().length >= 4) {
      const detected = detectCourierFromAwb(val);
      if (detected !== 'Lainnya / Manual') {
        setCourierName(detected);
      }
    }
  };

  // Quick fill demo scenarios
  const applyDemoScenario = (type: '1P' | '3P' | 'FBB') => {
    if (type === '1P') {
      setTrackingNumber('BES-RET-' + Math.floor(100000 + Math.random() * 900000));
      setCourierName('Blibli Express Service (BES)');
      setSenderName('Dian Kusuma');
      setSenderContact('081288990011');
      setSku('BLI-GADG-088');
      setProductName('Samsung Galaxy Buds2 Pro Graphite');
      setQuantity(1);
      setOwnershipType('FIRST_PARTY');
      setMerchantName('');
      setConditionNotes('Kotak utuh, segel plastik dibuka konsumen');
    } else if (type === '3P') {
      setTrackingNumber('00' + Math.floor(1000000000 + Math.random() * 9000000000));
      setCourierName('SiCepat');
      setSenderName('Rudi Hermawan');
      setSenderContact('085611224455');
      setSku('MCH-MODA-552');
      setProductName('Jaket Denim Trucker Indigo (Size L)');
      setQuantity(1);
      setOwnershipType('MERCHANT');
      setMerchantName('Denim Heritage Official');
      setConditionNotes('Salah ukuran, baju belum dipakai');
    } else {
      setTrackingNumber('JT-RET-' + Math.floor(100000 + Math.random() * 900000));
      setCourierName('J&T Express');
      setSenderName('Fanny Angelia');
      setSenderContact('087899001122');
      setSku('FBB-ACC-901');
      setProductName('Baseus GaN5 Fast Charger 65W Triple Port');
      setQuantity(2);
      setOwnershipType('FBB');
      setMerchantName('Baseus Official Store');
      setConditionNotes('Kemasan blister utuh tersegel');
    }
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    // Frontend validation
    if (ownershipType !== 'FIRST_PARTY' && !merchantName.trim()) {
      setError('Nama merchant wajib diisi untuk barang 3P (Merchant) atau FBB (Konsinyasi).');
      setIsLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/inbound', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trackingNumber,
          courierName,
          senderName,
          senderContact,
          notes,
          sku,
          productName,
          quantity: Number(quantity),
          ownershipType,
          merchantName: ownershipType === 'FIRST_PARTY' ? null : merchantName,
          conditionNotes,
          stagingBinId: stagingBinId || null,
        }),
      });

      const json = await res.json();

      if (!res.ok) {
        throw new Error(json.error || 'Gagal menyimpan paket inbound.');
      }

      onSuccess();
      onClose();
    } catch (err) {
      console.error(err);
      setError(errorMessage(err, 'Terjadi kesalahan sistem.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
      <div className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded bg-blue-50 text-[#0A66C2]">
              <ScanBarcode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Registrasi Paket Inbound Baru
              </h2>
              <p className="text-xs text-slate-500">
                Pencatatan resi kirim, unboxing awal, dan alokasi bin sementara.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {/* Quick Scenario Pills */}
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#0A66C2]" />
              Quick Fill Skenario Demo:
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyDemoScenario('1P')}
                className="px-2.5 py-1 text-[11px] rounded bg-white border border-slate-300 text-slate-700 hover:border-[#0A66C2] hover:text-[#0A66C2] font-semibold transition-colors"
              >
                1P (Gudang Blibli)
              </button>
              <button
                type="button"
                onClick={() => applyDemoScenario('3P')}
                className="px-2.5 py-1 text-[11px] rounded bg-white border border-slate-300 text-slate-700 hover:border-[#0A66C2] hover:text-[#0A66C2] font-semibold transition-colors"
              >
                3P (Merchant Seller)
              </button>
              <button
                type="button"
                onClick={() => applyDemoScenario('FBB')}
                className="px-2.5 py-1 text-[11px] rounded bg-white border border-slate-300 text-slate-700 hover:border-[#0A66C2] hover:text-[#0A66C2] font-semibold transition-colors"
              >
                FBB (Titip Gudang)
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {error}
            </div>
          )}

          {/* Section 1: Ekspedisi & Pengirim */}
          <div className="space-y-3">
            <div className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5 border-b border-slate-100 pb-1">
              <Truck className="w-4 h-4 text-[#0A66C2]" />
              <span>Informasi Resi & Ekspedisi</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Nomor Resi / AWB Paket"
                placeholder="Contoh: BES-12345 atau 00428819..."
                value={trackingNumber}
                onChange={(e) => handleAwbChange(e.target.value)}
                isBarcodeScanner
                required
              />

              <Input
                label="Nama Kurir / Ekspedisi"
                placeholder="Pilih atau ketik nama ekspedisi"
                value={courierName}
                onChange={(e) => setCourierName(e.target.value)}
                hint="Terdeteksi otomatis dari awalan resi"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Nama Pengirim (Konsumen)"
                placeholder="Nama lengkap pengirim"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                required
              />

              <Input
                label="No. Kontak / WhatsApp (Opsional)"
                placeholder="0812xxxxxxx"
                value={senderContact}
                onChange={(e) => setSenderContact(e.target.value)}
              />
            </div>
          </div>

          {/* Section 2: Detail Barang & Kepemilikan */}
          <div className="space-y-3 pt-2">
            <div className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5 border-b border-slate-100 pb-1">
              <Package className="w-4 h-4 text-[#0A66C2]" />
              <span>Detail Barang & Model Kepemilikan</span>
            </div>

            {/* Ownership Type Selection Pills */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Tipe Kepemilikan Barang (Domain Logic Strategy)
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setOwnershipType('FIRST_PARTY')}
                  className={`p-2.5 rounded-md border text-left transition-all ${
                    ownershipType === 'FIRST_PARTY'
                      ? 'bg-blue-50 border-[#0A66C2] text-[#0A66C2] font-semibold'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold font-mono">1P — Gudang</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Milik Blibli sendiri</div>
                </button>

                <button
                  type="button"
                  onClick={() => setOwnershipType('MERCHANT')}
                  className={`p-2.5 rounded-md border text-left transition-all ${
                    ownershipType === 'MERCHANT'
                      ? 'bg-blue-50 border-[#0A66C2] text-[#0A66C2] font-semibold'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold font-mono">3P — Merchant</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Toko / Seller luar</div>
                </button>

                <button
                  type="button"
                  onClick={() => setOwnershipType('FBB')}
                  className={`p-2.5 rounded-md border text-left transition-all ${
                    ownershipType === 'FBB'
                      ? 'bg-blue-50 border-[#0A66C2] text-[#0A66C2] font-semibold'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold font-mono">FBB — Konsinyasi</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Titip di rak gudang</div>
                </button>
              </div>
            </div>

            {/* Dynamic Merchant Name Field */}
            {ownershipType !== 'FIRST_PARTY' && (
              <Input
                label="Nama Toko / Official Merchant *"
                placeholder="Contoh: Anker Official / Ventela Store"
                value={merchantName}
                onChange={(e) => setMerchantName(e.target.value)}
                hint="Wajib diisi untuk menentukan tujuan retur / notifikasi seller"
                required
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label="SKU Barang"
                placeholder="SKU-XXXX-001"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                required
              />

              <div className="sm:col-span-2">
                <Input
                  label="Nama Produk"
                  placeholder="Nama barang / produk lengkap"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Jumlah (Quantity)"
                type="number"
                min="1"
                max="999"
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                required
              />

              {/* Bin Selection */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Alokasi Bin Sementara (Inbound Staging)
                </label>
                <select
                  value={stagingBinId}
                  onChange={(e) => setStagingBinId(e.target.value)}
                  className="w-full h-9 px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2] focus:ring-2 focus:ring-[#0A66C2]/15"
                >
                  {bins.map((bin) => (
                    <option key={bin.id} value={bin.id}>
                      {bin.code} — {bin.label} (Isi: {bin.currentOccupancy}/{bin.capacity})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <Input
              label="Catatan Unboxing / Kerusakan Awal (Opsional)"
              placeholder="Contoh: Kardus penyok dari kurir, segel masih utuh..."
              value={conditionNotes}
              onChange={(e) => setConditionNotes(e.target.value)}
            />
          </div>

          {/* Action Buttons */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={onClose}
              disabled={isLoading}
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={isLoading}
            >
              <span>Simpan & Buat Tiket RMA</span>
              <ArrowRight className="w-4 h-4 ml-1.5" />
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
