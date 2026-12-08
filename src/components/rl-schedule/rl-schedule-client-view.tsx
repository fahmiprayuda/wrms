'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { CalendarClock, Search, Loader2, CheckCircle2, AlertCircle, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';

const DESTINATION_TYPES = [
    { value: 'MERCHANT', label: 'Merchant / Seller' },
    { value: 'CUSTOMER', label: 'Customer' },
    { value: 'SUPPLIER', label: 'Supplier' },
    { value: 'SERVICE_CENTER', label: 'Service Center' },
];

interface RlScheduleClientViewProps {
    initialSchedules: any[];
}

export function RlScheduleClientView({ initialSchedules }: RlScheduleClientViewProps) {
    const [tab, setTab] = useState<'INPUT' | 'WAITING'>('INPUT');
    const [schedules, setSchedules] = useState(initialSchedules);

    // --- Tab Input Jadwal Harian ---
    const [query, setQuery] = useState('');
    const [searchResults, setSearchResults] = useState<any[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [selectedItem, setSelectedItem] = useState<any | null>(null);
    const [scheduledDate, setScheduledDate] = useState('');
    const [destinationType, setDestinationType] = useState('MERCHANT');
    const [destinationName, setDestinationName] = useState('');
    const [notes, setNotes] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    useEffect(() => {
        if (!query.trim()) {
            setSearchResults([]);
            return;
        }
        const timeout = setTimeout(async () => {
            setIsSearching(true);
            try {
                const res = await fetch(`/api/rl-schedule?search=${encodeURIComponent(query)}`);
                const json = await res.json();
                setSearchResults(json.data || []);
            } finally {
                setIsSearching(false);
            }
        }, 300);
        return () => clearTimeout(timeout);
    }, [query]);

    function pickItem(item: any) {
        setSelectedItem(item);
        if (item.outboundSchedule) {
            setScheduledDate(new Date(item.outboundSchedule.scheduledDate).toISOString().slice(0, 10));
            setDestinationType(item.outboundSchedule.destinationType);
            setDestinationName(item.outboundSchedule.destinationName);
            setNotes(item.outboundSchedule.notes || '');
        } else {
            setScheduledDate('');
            setDestinationType('MERCHANT');
            setDestinationName('');
            setNotes('');
        }
    }

    async function handleSubmitSchedule() {
        if (!selectedItem || !scheduledDate || !destinationName.trim()) {
            setMessage({ type: 'error', text: 'Pilih barang, tanggal, dan nama tujuan wajib diisi.' });
            return;
        }
        setIsSubmitting(true);
        setMessage(null);
        try {
            const res = await fetch('/api/rl-schedule', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    returnItemId: selectedItem.id,
                    scheduledDate,
                    destinationType,
                    destinationName,
                    notes,
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Gagal menyimpan jadwal');

            setMessage({ type: 'success', text: json.message });
            setSchedules((prev) => {
                const withoutOld = prev.filter((s) => s.returnItemId !== selectedItem.id);
                return [...withoutOld, json.data];
            });
            setSelectedItem(null);
            setQuery('');
            setSearchResults([]);
        } catch (error: unknown) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
        } finally {
            setIsSubmitting(false);
        }
    }

    // --- Tab Menunggu Kedatangan Fisik (ADR-012) ---
    const waitingSchedules = useMemo(
        () => schedules.filter((s) => !s.returnItem?.outboundHandoverManifestId),
        [schedules]
    );

    return (
        <div className="p-6 space-y-5 max-w-5xl mx-auto">
            <div>
                <h1 className="text-lg font-bold text-slate-900">Jadwal RL (Reverse Logistics)</h1>
                <p className="text-xs text-slate-500 mt-0.5">Penjadwalan harian pengeluaran barang ke Merchant/Customer/Supplier/Service Center</p>
            </div>

            <div className="flex gap-2 border-b border-slate-200">
                <button
                    onClick={() => setTab('INPUT')}
                    className={clsx(
                        'flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 -mb-px',
                        tab === 'INPUT' ? 'border-[#0A66C2] text-[#0A66C2]' : 'border-transparent text-slate-500 hover:text-slate-800'
                    )}
                >
                    <CalendarClock className="w-3.5 h-3.5" />
                    Input Jadwal Harian
                </button>
                <button
                    onClick={() => setTab('WAITING')}
                    className={clsx(
                        'flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 -mb-px',
                        tab === 'WAITING' ? 'border-[#0A66C2] text-[#0A66C2]' : 'border-transparent text-slate-500 hover:text-slate-800'
                    )}
                >
                    <Clock className="w-3.5 h-3.5" />
                    Menunggu Kedatangan Fisik
                    <span className="ml-1 px-1.5 py-0.2 rounded text-[10px] font-mono bg-slate-100 text-slate-500">
                        {waitingSchedules.length}
                    </span>
                </button>
            </div>

            {tab === 'INPUT' && (
                <div className="space-y-4">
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

                    <div className="relative max-w-md">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Cari RMA / SKU / nama produk..."
                            className="w-full pl-8 pr-3 py-2 rounded-md border border-slate-300 text-xs"
                        />
                        {isSearching && <Loader2 className="w-3.5 h-3.5 animate-spin absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />}
                    </div>

                    {searchResults.length > 0 && !selectedItem && (
                        <div className="border border-slate-200 rounded-md divide-y divide-slate-100 max-w-md">
                            {searchResults.map((item) => (
                                <button
                                    key={item.id}
                                    onClick={() => pickItem(item)}
                                    className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50"
                                >
                                    <div className="font-medium text-slate-800">{item.productName}</div>
                                    <div className="text-[10px] text-slate-500 font-mono">
                                        {item.sku} · {item.returnOrder?.rmaNumber}
                                        {item.outboundSchedule && ' · sudah ada jadwal'}
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}

                    {selectedItem && (
                        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 max-w-md">
                            <div className="flex items-center justify-between">
                                <div>
                                    <div className="text-xs font-bold text-slate-800">{selectedItem.productName}</div>
                                    <div className="text-[10px] text-slate-500 font-mono">
                                        {selectedItem.sku} · {selectedItem.returnOrder?.rmaNumber}
                                    </div>
                                </div>
                                <button onClick={() => setSelectedItem(null)} className="text-[10px] text-slate-400 hover:text-slate-600">
                                    Ganti
                                </button>
                            </div>

                            <div>
                                <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">Tanggal Jadwal</label>
                                <input
                                    type="date"
                                    value={scheduledDate}
                                    onChange={(e) => setScheduledDate(e.target.value)}
                                    className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">Tujuan</label>
                                <select
                                    value={destinationType}
                                    onChange={(e) => setDestinationType(e.target.value)}
                                    className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                                >
                                    {DESTINATION_TYPES.map((d) => (
                                        <option key={d.value} value={d.value}>
                                            {d.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">Nama Tujuan</label>
                                <input
                                    value={destinationName}
                                    onChange={(e) => setDestinationName(e.target.value)}
                                    placeholder="mis: Toko Jaya Abadi / John Doe"
                                    className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">Catatan (opsional)</label>
                                <input
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                    className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs"
                                />
                            </div>

                            <Button size="sm" onClick={handleSubmitSchedule} disabled={isSubmitting}>
                                {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Simpan Jadwal'}
                            </Button>
                        </div>
                    )}
                </div>
            )}

            {tab === 'WAITING' && (
                <div className="border border-slate-200 rounded-md overflow-hidden">
                    {waitingSchedules.length === 0 ? (
                        <p className="text-xs text-slate-500 py-8 text-center">Tidak ada jadwal yang menunggu kedatangan fisik.</p>
                    ) : (
                        <table className="w-full text-xs">
                            <thead className="bg-slate-50 text-slate-500 text-left">
                                <tr>
                                    <th className="py-2 px-3">RMA</th>
                                    <th className="py-2 px-3">SKU / Produk</th>
                                    <th className="py-2 px-3">Tgl Jadwal</th>
                                    <th className="py-2 px-3">Tujuan</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {waitingSchedules.map((s) => (
                                    <tr key={s.id}>
                                        <td className="py-2 px-3 font-mono text-[11px]">{s.returnItem?.returnOrder?.rmaNumber}</td>
                                        <td className="py-2 px-3">
                                            <div className="font-medium text-slate-800">{s.returnItem?.productName}</div>
                                            <div className="text-[10px] text-slate-500 font-mono">{s.returnItem?.sku}</div>
                                        </td>
                                        <td className="py-2 px-3">{new Date(s.scheduledDate).toLocaleDateString('id-ID')}</td>
                                        <td className="py-2 px-3">
                                            {s.destinationType} — {s.destinationName}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            )}
        </div>
    );
}
