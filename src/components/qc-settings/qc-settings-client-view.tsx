'use client';

import React, { useState } from 'react';
import {
  SlidersHorizontal,
  Plus,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Power,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface QcOptionRecord {
  id: string;
  code: string;
  label: string;
  description: string | null;
  defaultBinType: string | null;
  isActive: boolean;
  sortOrder: number;
}

interface QcSettingsClientViewProps {
  initialOptions: QcOptionRecord[];
}

export function QcSettingsClientView({ initialOptions }: QcSettingsClientViewProps) {
  const [options, setOptions] = useState<QcOptionRecord[]>(initialOptions);

  // Form tambah opsi baru
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState<number>(10);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/qc-options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          optionType: 'CATEGORY',
          code,
          label,
          description: description.trim() || null,
          sortOrder: Number(sortOrder) || 0,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Gagal menambahkan opsi QC.');
        return;
      }

      setOptions((prev) => [...prev, json.data]);
      setSuccessMsg(
        `✓ Storage "${json.data.label}" berhasil ditambahkan.`
      );
      setCode('');
      setLabel('');
      setDescription('');
      setSortOrder((prev) => prev + 1);
    } catch (err) {
      console.error(err);
      setErrorMsg('Terjadi kesalahan jaringan.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (opt: QcOptionRecord) => {
    setTogglingId(opt.id);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/qc-options', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: opt.id,
          isActive: !opt.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Gagal memperbarui status opsi.');
        return;
      }
      setOptions((prev) => prev.map((o) => (o.id === opt.id ? json.data : o)));
    } catch (err) {
      console.error(err);
      setErrorMsg('Terjadi kesalahan jaringan.');
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Konfigurasi Storage QC
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                <ShieldCheck className="w-3 h-3" />
                Super Admin Only
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Storage yang bisa dipilih QC untuk barang yang disimpan. Send MP dan Send Cust selalu tersedia di form QC.
            </p>
          </div>
        </div>

      </div>

      {/* Form Tambah Opsi Baru */}
      <form
        onSubmit={handleCreate}
        className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-4"
      >
        <div className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[#0A66C2]" />
          <span>
            Tambah Storage Baru
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-3">
            <Input
              label="Kode Unik"
              placeholder="Misal: KEEP_CLAIM"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
          </div>
          <div className="sm:col-span-3">
            <Input
              label="Label Tampilan"
              placeholder="Misal: Keep Claim"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              required
            />
          </div>
          <div className="sm:col-span-4">
            <Input
              label="Keterangan Singkat (Opsional)"
              placeholder="Catatan singkat, tidak tampil di form QC"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isSubmitting}
              isLoading={isSubmitting}
              className="w-full h-9 gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah</span>
            </Button>
          </div>
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
      </form>

      {/* Tabel Daftar Opsi */}
      <div className="rounded-lg bg-white border border-slate-200 shadow-2xs overflow-hidden">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600 font-semibold bg-slate-50/80">
              <th className="py-3 px-4">KODE</th>
              <th className="py-3 px-4">LABEL</th>
              <th className="py-3 px-4">KETERANGAN</th>
              <th className="py-3 px-4">STATUS</th>
              <th className="py-3 px-4 text-right">AKSI</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {options.map((opt) => (
              <tr key={opt.id} className="hover:bg-slate-50/60">
                <td className="py-3 px-4 font-mono font-bold text-[#0A66C2] whitespace-nowrap">
                  {opt.code}
                </td>
                <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                  {opt.label}
                </td>
                <td className="py-3 px-4 text-slate-600">{opt.description || '—'}</td>
                <td className="py-3 px-4 whitespace-nowrap">
                  {opt.isActive ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                      Aktif
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                      Nonaktif
                    </span>
                  )}
                </td>
                <td className="py-3 px-4 text-right whitespace-nowrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleToggleActive(opt)}
                    disabled={togglingId === opt.id}
                    className="gap-1.5 text-xs h-7"
                  >
                    <Power className="w-3 h-3" />
                    <span>{opt.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
