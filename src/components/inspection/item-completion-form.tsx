'use client';

import React, { useState } from 'react';
import { z } from 'zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PENDING_QC_HREF } from '@/constants/inspection';
import { ArrowLeft, Info, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DraftNotice } from '@/components/ui/draft-notice';
import { ReportMissingButton, type MissingReport } from '@/components/inspection/report-missing-button';
import { Input } from '@/components/ui/input';
import { useFormDraft } from '@/lib/use-form-draft';
import { TRADE_TYPE_LABELS, TradeType } from '@/types/domain';

const draftSchema = z.object({
  tradeType: z.enum(TradeType).or(z.literal('')),
  items: z.array(
    z.object({ sku: z.string(), productName: z.string(), quantity: z.string(), merchantName: z.string() })
  ),
});
type Draft = z.infer<typeof draftSchema>;
type DraftItem = Draft['items'][number];

export interface MasterPrefill {
  tradeType: TradeType;
  items: { sku: string; productName: string; quantity: number; merchantName: string | null }[];
}

interface ItemCompletionFormProps {
  order: { id: string; rmaNumber: string; trackingNumber: string };
  /** Terisi bila Master Data RMA ini baru di-import setelah paketnya diterima. */
  prefill: MasterPrefill | null;
  /** Alasan data belum boleh dilengkapi. */
  blockedReason: string | null;
  report: MissingReport | null;
  returnHref: string;
  userId: string;
}

const EMPTY_ITEM: DraftItem = { sku: '', productName: '', quantity: '1', merchantName: '' };

export function ItemCompletionForm({ order, prefill, blockedReason, report, returnHref, userId }: ItemCompletionFormProps) {
  const router = useRouter();
  const { values, setValues, restored, reset, discard } = useFormDraft<Draft>({
    key: blockedReason ? null : `wrms_item_data_${userId}_${order.id}`,
    // Data yang baru di-import dari Master Data menggantikan isian manual.
    base: JSON.stringify(prefill),
    initial: () => ({
      tradeType: prefill?.tradeType ?? '',
      items: prefill
        ? prefill.items.map((i) => ({ ...i, quantity: String(i.quantity), merchantName: i.merchantName ?? '' }))
        : [EMPTY_ITEM],
    }),
    parse: (saved) => draftSchema.safeParse(saved).data ?? null,
  });
  const { tradeType, items } = values;
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const update = (index: number, patch: Partial<DraftItem>) =>
    setValues((prev) => ({ ...prev, items: prev.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/inspection/complete-item', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          returnOrderId: order.id,
          tradeType,
          items: items.map((i) => ({ ...i, quantity: Number(i.quantity) })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan data barang.');
      discard();
      // Halaman yang sama lalu menampilkan form pemeriksaan QC.
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data barang.');
      setSubmitting(false);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-3xl mx-auto">
      <div className="flex items-center gap-3">
        <Link
          href={returnHref}
          className="p-2 rounded-md bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
          title="Kembali"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">Lengkapi Data Barang — {order.rmaNumber}</h1>
          <p className="text-xs text-slate-500">
            AWB <span className="font-mono">{order.trackingNumber || '—'}</span>
          </p>
        </div>
        {report && (
          <div className="ml-auto">
            <ReportMissingButton {...report} onReported={() => router.push(PENDING_QC_HREF)} />
          </div>
        )}
      </div>

      {blockedReason ? (
        <p role="alert" className="flex items-center gap-2 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
          <TriangleAlert className="w-4 h-4 shrink-0" />
          {blockedReason}
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="p-5 rounded-lg bg-white border border-slate-200 shadow-xs space-y-5">
          <p className="flex items-start gap-2 p-3 rounded-md bg-blue-50 border border-blue-200 text-xs text-blue-900">
            <Info className="w-4 h-4 text-[#0A66C2] shrink-0" />
            {prefill
              ? 'Data ini diambil dari Master Data. Cocokkan dengan barang fisiknya sebelum disimpan.'
              : 'RMA ini tidak ada di Master Data. Isi sesuai barang fisiknya, lalu form pemeriksaan QC terbuka.'}
          </p>

          {restored && (
            <DraftNotice
              onStartOver={() => {
                reset();
                setError('');
              }}
              disabled={submitting}
            />
          )}

          <div className="space-y-1.5 max-w-xs">
            <label htmlFor="tradeType" className="block text-xs font-semibold text-slate-700">
              Tipe Trade<span className="text-rose-500 ml-0.5">*</span>
            </label>
            <select
              id="tradeType"
              required
              value={tradeType}
              onChange={(e) => setValues((prev) => ({ ...prev, tradeType: e.target.value as TradeType }))}
              className="w-full h-9 px-3 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]"
            >
              <option value="" disabled>Pilih tipe trade</option>
              {Object.values(TRADE_TYPE_LABELS).map((t) => (
                <option key={t.code} value={t.code}>{t.code} — {t.label}</option>
              ))}
            </select>
          </div>

          {items.map((item, index) => (
            <fieldset key={index} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {items.length > 1 && (
                <legend className="mb-2 text-xs font-bold text-slate-800">Barang {index + 1}</legend>
              )}
              <Input
                id={`sku-${index}`}
                label="SKU"
                required
                maxLength={200}
                autoFocus={index === 0 && !prefill}
                value={item.sku}
                onChange={(e) => update(index, { sku: e.target.value })}
                // Scanner mengirim Enter setelah kode; jangan sampai form terkirim.
                onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
              />
              <Input
                id={`quantity-${index}`}
                label="Quantity"
                type="number"
                required
                min={1}
                max={9999}
                value={item.quantity}
                onChange={(e) => update(index, { quantity: e.target.value })}
              />
              <Input
                id={`productName-${index}`}
                label="Nama Produk"
                required
                maxLength={200}
                value={item.productName}
                onChange={(e) => update(index, { productName: e.target.value })}
              />
              {(tradeType === 'TC' || tradeType === 'CC') && (
                <Input
                  id={`merchantName-${index}`}
                  label="Nama Merchant"
                  required
                  maxLength={200}
                  value={item.merchantName}
                  onChange={(e) => update(index, { merchantName: e.target.value })}
                />
              )}
            </fieldset>
          ))}

          {error && (
            <p role="alert" className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</p>
          )}

          <div className="flex justify-end">
            <Button type="submit" isLoading={submitting}>Simpan &amp; Lanjut Periksa</Button>
          </div>
        </form>
      )}
    </div>
  );
}
