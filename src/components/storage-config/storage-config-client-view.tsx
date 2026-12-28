'use client';

import React, { useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { Warehouse, Plus, Trash2, Printer, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BIN_TYPE_PREFIXES, generateStorageBinCode } from '@/constants/rma';
import { printBinLabels } from '@/lib/bin-label';
import { BIN_TYPE_LABELS } from '@/lib/storage';

const BIN_TYPE_OPTIONS = Object.entries(BIN_TYPE_LABELS).map(([value, label]) => ({
    value,
    label,
    prefix: BIN_TYPE_PREFIXES[value],
}));

function previewCode(binType: string, zone: string, rack: string, level: string) {
    if (!zone || !rack || !level) return null;
    return generateStorageBinCode(binType, Number(zone), Number(rack), Number(level));
}

interface Bin {
    id: string;
    code: string;
    label: string;
    binType: string;
    currentOccupancy: number;
    zone: number | null;
    rack: number | null;
    level: number | null;
}

export function StorageConfigClientView({ initialBins }: { initialBins: Bin[] }) {
    const [bins, setBins] = useState<Bin[]>(initialBins);
    const [filterType, setFilterType] = useState('ALL');
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const [showForm, setShowForm] = useState(false);
    const [binType, setBinType] = useState('NOT_MATCH');
    const [zone, setZone] = useState('');
    const [rack, setRack] = useState('');
    const [level, setLevel] = useState('');
    const [label, setLabel] = useState('');
    /** Bin yang labelnya akan dicetak. */
    const [selected, setSelected] = useState<Set<string>>(new Set());

    const filteredBins = useMemo(
        () => (filterType === 'ALL' ? bins : bins.filter((b) => b.binType === filterType)),
        [bins, filterType]
    );

    const codePreview = previewCode(binType, zone, rack, level);

    async function handleCreate() {
        if (!zone || !rack || !level || !label.trim()) {
            setMessage({ type: 'error', text: 'Semua field wajib diisi.' });
            return;
        }
        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/storage-bins', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    binType,
                    zone: Number(zone),
                    rack: Number(rack),
                    level: Number(level),
                    label: label.trim(),
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal membuat bin.');

            setBins((prev) => [...prev, json.data]);
            setMessage({ type: 'success', text: json.message });
            setZone('');
            setRack('');
            setLevel('');
            setLabel('');
            setShowForm(false);
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    const selectedBins = bins.filter((b) => selected.has(b.id));
    const allVisibleSelected = filteredBins.length > 0 && filteredBins.every((b) => selected.has(b.id));

    function select(ids: string[], checked: boolean) {
        setSelected((prev) => {
            const next = new Set(prev);
            for (const id of ids) {
                if (checked) next.add(id);
                else next.delete(id);
            }
            return next;
        });
    }

    function handlePrint(list: Bin[]) {
        const opened = printBinLabels(list);
        setMessage(opened ? null : { type: 'error', text: 'Jendela cetak diblokir browser. Izinkan pop-up untuk halaman ini, lalu coba lagi.' });
    }

    async function handleDelete(bin: Bin) {
        if (bin.currentOccupancy > 0) return;
        if (!confirm(`Hapus bin "${bin.code}"?`)) return;

        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch(`/api/storage-bins?binId=${bin.id}`, { method: 'DELETE' });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal menghapus bin.');

            setBins((prev) => prev.filter((b) => b.id !== bin.id));
            setMessage({ type: 'success', text: json.message });
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    return (
        <div className="p-6 space-y-5 max-w-6xl mx-auto">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                        <Warehouse className="w-5 h-5 text-[#0A66C2]" />
                        Storage Bin Management
                    </h1>
                    <p className="text-xs text-slate-500 mt-0.5">Kelola bin storage: kategori, koordinat Zona-Rak-Level, dan cetak label rak</p>
                </div>
                <Button size="sm" onClick={() => setShowForm((v) => !v)}>
                    <Plus className="w-3.5 h-3.5 mr-1" /> Tambah Bin
                </Button>
            </div>

            {message && (
                <div
                    className={clsx(
                        'flex items-start gap-2 px-3 py-2 rounded-md text-xs border',
                        message.type === 'success'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                    )}
                >
                    {message.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{message.text}</span>
                </div>
            )}

            {showForm && (
                <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 max-w-lg">
                    <div>
                        <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">Kategori</label>
                        <select
                            value={binType}
                            onChange={(e) => setBinType(e.target.value)}
                            className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                        >
                            {BIN_TYPE_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>
                                    {o.label} ({o.prefix})
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                        <div>
                            <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">Zona</label>
                            <input
                                type="number"
                                min={1}
                                value={zone}
                                onChange={(e) => setZone(e.target.value)}
                                className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">Rak</label>
                            <input
                                type="number"
                                min={1}
                                value={rack}
                                onChange={(e) => setRack(e.target.value)}
                                className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">Level</label>
                            <input
                                type="number"
                                min={1}
                                value={level}
                                onChange={(e) => setLevel(e.target.value)}
                                className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                            />
                        </div>
                    </div>
                    {codePreview && (
                        <p className="text-[11px] text-slate-500">
                            Kode yang akan dibuat: <span className="font-mono font-semibold text-[#0A66C2]">{codePreview}</span>
                        </p>
                    )}
                    <div>
                        <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">Label</label>
                        <input
                            value={label}
                            onChange={(e) => setLabel(e.target.value)}
                            placeholder="mis: Rak Notmatch Zona 1"
                            className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                        />
                    </div>
                    <Button size="sm" onClick={handleCreate} disabled={isSubmitting}>
                        {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Simpan Bin'}
                    </Button>
                </div>
            )}

            <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Filter kategori:</span>
                <select
                    value={filterType}
                    onChange={(e) => setFilterType(e.target.value)}
                    className="px-2 py-1.5 rounded border border-slate-300 text-xs"
                >
                    <option value="ALL">Semua Kategori</option>
                    {BIN_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                            {o.label}
                        </option>
                    ))}
                </select>
                <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    disabled={selectedBins.length === 0}
                    onClick={() => handlePrint(selectedBins)}
                >
                    <Printer className="w-3.5 h-3.5 mr-1.5" /> Cetak Label ({selectedBins.length})
                </Button>
            </div>

            <div className="border border-slate-200 rounded-md overflow-hidden">
                <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 text-left">
                        <tr>
                            <th className="py-2 px-3 w-8">
                                <input
                                    type="checkbox"
                                    className="w-4 h-4 align-middle"
                                    aria-label="Pilih semua bin yang tampil"
                                    checked={allVisibleSelected}
                                    disabled={filteredBins.length === 0}
                                    onChange={() => select(filteredBins.map((b) => b.id), !allVisibleSelected)}
                                />
                            </th>
                            <th className="py-2 px-3">Kode</th>
                            <th className="py-2 px-3">Label</th>
                            <th className="py-2 px-3">Kategori</th>
                            <th className="py-2 px-3">Zona/Rak/Level</th>
                            <th className="py-2 px-3">Qty tersimpan</th>
                            <th className="py-2 px-3 text-right">Aksi</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {filteredBins.map((bin) => {
                            return (
                                <tr key={bin.id}>
                                    <td className="py-2 px-3">
                                        <input
                                            type="checkbox"
                                            className="w-4 h-4 align-middle"
                                            aria-label={`Pilih ${bin.code}`}
                                            checked={selected.has(bin.id)}
                                            onChange={(e) => select([bin.id], e.target.checked)}
                                        />
                                    </td>
                                    <td className="py-2 px-3 font-mono font-semibold text-[#0A66C2]">{bin.code}</td>
                                    <td className="py-2 px-3">{bin.label}</td>
                                    <td className="py-2 px-3">
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px]">
                                            {BIN_TYPE_LABELS[bin.binType] ?? bin.binType}
                                        </span>
                                    </td>
                                    <td className="py-2 px-3 font-mono text-[11px]">
                                        {bin.zone ?? '-'}/{bin.rack ?? '-'}/{bin.level ?? '-'}
                                    </td>
                                    <td className="py-2 px-3 font-mono">{bin.currentOccupancy}</td>
                                    <td className="py-2 px-3 text-right">
                                        <button
                                            onClick={() => handlePrint([bin])}
                                            className="text-slate-500 hover:text-[#0A66C2] mr-3"
                                            title="Cetak label"
                                            aria-label={`Cetak label ${bin.code}`}
                                        >
                                            <Printer className="w-3.5 h-3.5 inline" />
                                        </button>
                                        <button
                                            onClick={() => handleDelete(bin)}
                                            disabled={bin.currentOccupancy > 0}
                                            title={
                                                bin.currentOccupancy > 0
                                                    ? `Tidak bisa dihapus, masih ada ${bin.currentOccupancy} item`
                                                    : 'Hapus bin'
                                            }
                                            className={clsx(
                                                bin.currentOccupancy > 0 ? 'text-slate-200 cursor-not-allowed' : 'text-slate-400 hover:text-rose-600'
                                            )}
                                        >
                                            <Trash2 className="w-3.5 h-3.5 inline" />
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {filteredBins.length === 0 && (
                    <p className="text-xs text-slate-400 text-center py-8">Belum ada bin untuk kategori ini.</p>
                )}
            </div>
        </div>
    );
}
