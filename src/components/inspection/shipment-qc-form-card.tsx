'use client';

import React, { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Camera, CheckCircle2, Printer, ShieldCheck, X } from 'lucide-react';
import { clsx } from 'clsx';
import { koliLabel } from '@/constants/koli';
import { Button } from '@/components/ui/button';
import { GradeBadge } from '@/components/ui/badge';
import { InspectionGrade, TradeType, RmaStatus, ItemOwnership } from '@/types/domain';
import { generateBarcodeSvgString } from '@/lib/barcode';
import { errorMessage } from '@/lib/error-message';
import { printQcResultSlip } from '@/lib/qc-slip';
import {
  MAX_QC_PHOTOS,
  QC_CHECK_FIELDS,
  SHIP_OUT_ACTION_CODES,
  createInspectionSchema,
  destinationLabel,
  gradeFromChecks,
  qcChecksSchema,
  systemQuantityOf,
  type QcChecks,
  type QcDestination,
  type StoredChecks,
} from '@/lib/qc-form';

export interface QcOptionItem {
  id: string;
  optionType: 'CATEGORY' | 'ACTION';
  code: string;
  label: string;
  description: string | null;
  defaultBinType: string | null;
  isActive: boolean;
  sortOrder: number;
}

export interface InspectionRecordItem extends StoredChecks {
  id: string;
  shipmentId?: string | null;
  grade: InspectionGrade;
  qcCategoryCode?: string | null;
  qcCategoryLabel?: string | null;
  qcActionCode?: string | null;
  qcActionLabel?: string | null;
  physicalCondition: string;
  photoUrls?: string[];
  notes: string | null;
  inspectedAt: string | Date;
  inspector?: { name: string; email: string };
}

export interface ReturnItemWithInspection {
  id: string;
  sku: string;
  productName: string;
  quantity: number;
  tradeType: TradeType;
  ownershipType: ItemOwnership;
  merchantName: string | null;
  conditionNotes: string | null;
  currentGrade: InspectionGrade | null;
  currentBinId: string | null;
  inspectionRecords?: InspectionRecordItem[];
}

export interface ShipmentWithInspection {
  id: string;
  shipmentSeq: number;
  shipmentType: string;
  trackingNumber: string;
  courierName: string;
  koliCount: number;
  boxId?: string | null;
  boxIndex?: number | null;
  boxRmaCount?: number | null;
  handoverAt: string | Date;
  qcHandoverAt?: string | Date | null;
  qcHandoverManifest?: {
    completedAt?: string | Date | null;
    manifestNumber: string;
  } | null;
  qcReceivedAt?: string | Date | null;
  qcReceivedBy?: {
    name: string;
    email?: string;
  } | null;
  inspectionRecords?: InspectionRecordItem[];
}

export interface ReturnOrderWithItems {
  id: string;
  rmaNumber: string;
  orderItemId?: string | null;
  trackingNumber: string;
  courierName: string;
  senderName: string;
  senderContact: string;
  tradeType: TradeType;
  koliCount: number;
  notes: string | null;
  status: RmaStatus;
  isHandoverComplete: boolean;
  handoverAt: string | Date | null;
  receivedAt: string | Date;
  needsReQc?: boolean;
  reQcReason?: string | null;
  shipments?: ShipmentWithInspection[];
  returnItems: ReturnItemWithInspection[];
  handoverManifest?: {
    id: string;
    manifestNumber: string;
    driverName: string;
  } | null;
  qcHandoverManifest?: {
    manifestNumber: string;
  } | null;
  qcReceivedAt?: string | Date | null;
  qcReceivedBy?: {
    name: string;
    email?: string;
  } | null;
}

export function getRecordForShipment(
  item: ReturnItemWithInspection | null,
  shipment?: ShipmentWithInspection | null
) {
  if (!item) return null;
  if (shipment) {
    const direct =
      item.inspectionRecords?.find((r) => r.shipmentId === shipment.id);
    if (direct) return direct;
    if (shipment.shipmentSeq === 1) {
      return item.inspectionRecords?.find((r) => !r.shipmentId) || null;
    }
    return null;
  }
  return item.inspectionRecords?.[0] || null;
}

const ARRIVAL_TITLES: Record<string, string> = {
  MAIN: 'Kedatangan Utama',
  SUPPLEMENTARY: 'Paket Susulan',
  RETURN_FROM_SC: 'Kembali dari SC',
  RETURN_FROM_MP: 'Kembali dari MP',
  EXCHANGE_REPLACEMENT: 'Barang Tukar Guling',
};

type ChoiceKey = (typeof QC_CHECK_FIELDS)[number]['key'];
type Choices = { [K in ChoiceKey]: QcChecks[K] | null };

/** Jawaban awal: kosong, atau isi hasil QC yang sedang diubah. */
function initialChoices(record: InspectionRecordItem | null): Choices {
  return Object.fromEntries(QC_CHECK_FIELDS.map(({ key }) => [key, record?.[key] ?? null])) as Choices;
}

function initialDestination(record: InspectionRecordItem | null, categories: QcOptionItem[]): QcDestination | null {
  const actionCode = SHIP_OUT_ACTION_CODES.find((c) => c === record?.qcActionCode);
  if (actionCode) return { type: 'SHIP_OUT', actionCode };
  const category = categories.find((c) => c.code === record?.qcCategoryCode);
  return category ? { type: 'STORAGE', categoryCode: category.code } : null;
}

/** Pesan pertama per isian, dengan kunci nama isiannya. */
function fieldErrors(input: unknown): Record<string, string> {
  const parsed = createInspectionSchema.safeParse(input);
  const errors: Record<string, string> = {};
  for (const issue of parsed.error?.issues ?? []) {
    errors[String(issue.path[0] === 'checks' ? issue.path[1] : issue.path[0])] ??= issue.message;
  }
  return errors;
}

const optionClass = (selected: boolean) =>
  clsx(
    'rounded-md border text-xs cursor-pointer transition-colors has-focus-visible:ring-2 has-focus-visible:ring-[#0A66C2]',
    selected
      ? 'border-[#0A66C2] bg-blue-50 text-[#0A66C2] font-semibold'
      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
  );

function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-[11px] font-medium text-rose-700">{message}</p> : null;
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="p-4 rounded-lg bg-white border border-slate-200 shadow-2xs space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        {hint && <span className="text-[11px] text-slate-500">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

interface ShipmentQcFormCardProps {
  order: ReturnOrderWithItems;
  item: ReturnItemWithInspection;
  shipment: ShipmentWithInspection | null;
  qcCategories: QcOptionItem[];
  qcActions: QcOptionItem[];
  /** Pemeriksaan baru: hasil sebelumnya tidak dipakai sebagai isian awal. */
  startBlank?: boolean;
  /** Halaman tujuan setelah hasil disimpan. */
  returnHref: string;
}

export function ShipmentQcFormCard({
  order,
  item,
  shipment,
  qcCategories,
  qcActions,
  startBlank = false,
  returnHref,
}: ShipmentQcFormCardProps) {
  const router = useRouter();
  const formId = useId();
  const existingRec = startBlank ? null : getRecordForShipment(item, shipment);
  const systemQuantity = systemQuantityOf(item, item.inspectionRecords ?? []);

  const [choices, setChoices] = useState<Choices>(() => initialChoices(existingRec));
  const [quantity, setQuantity] = useState(existingRec?.physicalQuantity?.toString() ?? '');
  const [notes, setNotes] = useState(existingRec?.physicalCondition ?? '');
  const [photoUrls, setPhotoUrls] = useState<string[]>(existingRec?.photoUrls ?? []);
  const [destination, setDestination] = useState(() => initialDestination(existingRec, qcCategories));
  const [attempted, setAttempted] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const checks = { ...choices, physicalQuantity: quantity.trim() === '' ? null : Number(quantity) };
  const payload = {
    returnItemId: item.id,
    shipmentId: shipment?.id,
    checks,
    notes,
    photoUrls,
    destination,
  };
  const allErrors = fieldErrors(payload);
  const errors = attempted ? allErrors : {};
  const completeChecks = qcChecksSchema.safeParse(checks);
  const quantityGap = completeChecks.success ? completeChecks.data.physicalQuantity - systemQuantity : 0;

  const uploadPhotos = async (files: File[]) => {
    if (files.length === 0) return;
    if (photoUrls.length + files.length > MAX_QC_PHOTOS) {
      setFormError(`Maksimal ${MAX_QC_PHOTOS} foto per pemeriksaan QC.`);
      return;
    }
    setUploading(true);
    setFormError('');
    // Satu foto yang gagal tidak membatalkan foto lainnya.
    const failed: string[] = [];
    for (const file of files) {
      try {
        const body = new FormData();
        body.append('file', file);
        const res = await fetch('/api/upload', { method: 'POST', body });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        setPhotoUrls((prev) => [...prev, json.url]);
      } catch (err) {
        failed.push(`${file.name} (${errorMessage(err, 'gagal diunggah')})`);
      }
    }
    if (failed.length > 0) setFormError(`Foto gagal diunggah: ${failed.join(', ')}`);
    setUploading(false);
  };

  const handleSubmit = async () => {
    setAttempted(true);
    setFormError('');
    if (Object.keys(allErrors).length > 0) return;

    setSubmitting(true);
    try {
      const res = await fetch('/api/inspection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan hasil QC.');
      // Tombol tetap terkunci sampai pindah halaman supaya hasilnya tidak terkirim dua kali.
      router.push(returnHref);
      router.refresh();
    } catch (err) {
      setFormError(errorMessage(err, 'Terjadi kesalahan sistem.'));
      setSubmitting(false);
    }
  };

  const destinationOption = (option: QcOptionItem, value: QcDestination, selected: boolean) => (
    <label key={option.id} className={clsx(optionClass(selected), 'block p-2.5')}>
      <input
        type="radio"
        name={`${formId}-destination`}
        checked={selected}
        onChange={() => setDestination(value)}
        className="sr-only"
      />
      <span className="block font-semibold">{option.label}</span>
      {option.description && (
        <span className="block mt-0.5 text-[11px] font-normal text-slate-600">{option.description}</span>
      )}
    </label>
  );

  const missingCount = Object.keys(errors).length;

  return (
    <div className="p-5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldCheck className="w-4 h-4 text-[#0A66C2]" />
            <h2 className="text-sm font-bold text-slate-900">
              {shipment
                ? `Form QC #${shipment.shipmentSeq} — ${ARRIVAL_TITLES[shipment.shipmentType] ?? shipment.shipmentType}`
                : 'Form QC'}
            </h2>
            <span
              className={clsx(
                'px-2 py-0.5 rounded-full text-[11px] font-semibold border',
                existingRec
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  : 'bg-amber-100 text-amber-800 border-amber-200'
              )}
            >
              {existingRec ? destinationLabel(existingRec) : startBlank && order.needsReQc ? 'QC ulang' : 'Belum di-QC'}
            </span>
          </div>
          {shipment && (
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
              Resi: {shipment.trackingNumber} ({shipment.courierName}) • {koliLabel(shipment)} • Tiba:{' '}
              {new Date(shipment.handoverAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 self-end sm:self-center">
          <div className="px-2 py-1 rounded bg-white border border-slate-200 flex flex-col items-center">
            <div
              dangerouslySetInnerHTML={{ __html: generateBarcodeSvgString(order.rmaNumber, { height: 34, barWidth: 1.5 }) }}
            />
            <span className="font-mono text-[10px] font-bold text-slate-700 leading-none mt-0.5">{order.rmaNumber}</span>
          </div>
          {/* Yang dicetak selalu hasil tersimpan, bukan isian yang belum disimpan. */}
          {existingRec && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => printQcResultSlip({ ...existingRec, shipment, item, order })}
              className="gap-1.5 text-xs bg-white"
            >
              <Printer className="w-3.5 h-3.5 text-[#0A66C2]" />
              <span>Print Form</span>
            </Button>
          )}
        </div>
      </div>

      <Section title="1. Hasil cek" hint="Semua wajib diisi">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
          <div>
            <label htmlFor={`${formId}-qty`} className="block mb-1.5 text-xs font-semibold text-slate-800">
              {shipment?.shipmentType === 'SUPPLEMENTARY' ? 'Qty fisik total' : 'Qty fisik'}
            </label>
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <input
                id={`${formId}-qty`}
                type="number"
                inputMode="numeric"
                min={1}
                max={9999}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-24 h-9 px-3 rounded-md border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
              />
              <span>dari {systemQuantity} pcs di sistem</span>
            </div>
            {shipment?.shipmentType === 'SUPPLEMENTARY' && (
              <p className="mt-1 text-[11px] text-slate-500">Hitung juga barang dari kedatangan sebelumnya.</p>
            )}
            <FieldError message={errors.physicalQuantity} />
          </div>

          {QC_CHECK_FIELDS.map(({ key, label, options }) => (
            <fieldset key={key} className="min-w-0">
              <legend className="mb-1.5 text-xs font-semibold text-slate-800">{label}</legend>
              <div className="flex flex-wrap gap-2">
                {options.map((option) => {
                  const selected = choices[key] === option.value;
                  return (
                    <label key={option.label} className={clsx(optionClass(selected), 'inline-flex items-center h-9 px-3.5')}>
                      <input
                        type="radio"
                        name={`${formId}-${key}`}
                        checked={selected}
                        onChange={() => setChoices((prev) => ({ ...prev, [key]: option.value }))}
                        className="sr-only"
                      />
                      {option.label}
                    </label>
                  );
                })}
              </div>
              <FieldError message={errors[key]} />
            </fieldset>
          ))}
        </div>

        {completeChecks.success && (
          <p className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 text-xs text-slate-600">
            <GradeBadge grade={gradeFromChecks(completeChecks.data, systemQuantity)} />
            <span>Dihitung dari hasil cek.</span>
            {quantityGap !== 0 && (
              <span className="font-semibold text-amber-800">
                Qty {quantityGap > 0 ? 'lebih' : 'kurang'} {Math.abs(quantityGap)} pcs dari sistem.
              </span>
            )}
          </p>
        )}
      </Section>

      <Section title="2. Catatan" hint={`${notes.length}/500`}>
        <textarea
          aria-label="Catatan QC"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          maxLength={500}
          placeholder="Contoh: warna yang datang hitam, di pesanan putih. Charger tidak ada."
          className="w-full px-3 py-2 rounded-md border border-slate-300 bg-white text-xs focus:ring-2 focus:ring-[#0A66C2] focus:outline-hidden"
        />
        <FieldError message={errors.notes} />
      </Section>

      <Section title="3. Foto" hint={`${photoUrls.length}/${MAX_QC_PHOTOS} foto`}>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-dashed border-[#0A66C2] bg-blue-50/50 text-xs font-semibold text-[#0A66C2] cursor-pointer hover:bg-blue-50 has-focus-visible:ring-2 has-focus-visible:ring-[#0A66C2]">
            <Camera className="w-4 h-4" />
            <span>{uploading ? 'Mengunggah foto...' : 'Pilih / Ambil Foto QC'}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={uploading || photoUrls.length >= MAX_QC_PHOTOS}
              onChange={(e) => {
                uploadPhotos(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
              className="sr-only"
            />
          </label>
          <span className="text-[11px] text-slate-500">Minimal 1 foto. JPG, PNG, atau WebP, maks. 5 MB per foto.</span>
        </div>
        <FieldError message={errors.photoUrls} />

        {photoUrls.length > 0 && (
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 pt-1">
            {photoUrls.map((url, idx) => (
              <div
                key={url}
                className="relative rounded-md overflow-hidden border border-slate-200 bg-slate-100 aspect-square"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- foto QC lokal */}
                <img src={url} alt={`Foto QC ${idx + 1}`} className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => setPhotoUrls((prev) => prev.filter((u) => u !== url))}
                  aria-label={`Hapus foto ${idx + 1}`}
                  className="absolute top-1 right-1 p-1 rounded-full bg-rose-600 text-white shadow-xs"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="4. Barang mau ke mana?" hint="Pilih satu">
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-xs font-semibold text-slate-800">
            Simpan di gudang <span className="font-normal text-slate-500">(lewat Stock Control)</span>
          </legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {qcCategories.map((c) =>
              destinationOption(
                c,
                { type: 'STORAGE', categoryCode: c.code },
                destination?.type === 'STORAGE' && destination.categoryCode === c.code
              )
            )}
          </div>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-xs font-semibold text-slate-800">
            Langsung ke Packer <span className="font-normal text-slate-500">(tidak masuk storage)</span>
          </legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {SHIP_OUT_ACTION_CODES.flatMap((actionCode) => {
              const option = qcActions.find((a) => a.code === actionCode);
              return option
                ? [
                    destinationOption(
                      option,
                      { type: 'SHIP_OUT', actionCode },
                      destination?.type === 'SHIP_OUT' && destination.actionCode === actionCode
                    ),
                  ]
                : [];
            })}
          </div>
        </fieldset>
        <FieldError message={errors.destination} />
      </Section>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {(formError || missingCount > 0) && (
          <p role="alert" className="flex items-center gap-2 text-xs font-medium text-rose-700">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {formError || `${missingCount} isian belum lengkap.`}
          </p>
        )}
        <Button onClick={handleSubmit} disabled={uploading} isLoading={submitting} className="gap-1.5">
          <CheckCircle2 className="w-4 h-4" />
          {existingRec ? 'Update Hasil QC' : 'Simpan Hasil QC'}
          {shipment ? ` #${shipment.shipmentSeq}` : ''}
        </Button>
      </div>
    </div>
  );
}
