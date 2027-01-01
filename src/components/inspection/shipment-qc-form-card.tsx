'use client';

import React, { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Camera, CheckCheck, CheckCircle2, Info, Minus, Plus, Printer, ShieldCheck, X } from 'lucide-react';
import { clsx } from 'clsx';
import { koliLabel } from '@/constants/koli';
import { Button } from '@/components/ui/button';
import { DraftNotice } from '@/components/ui/draft-notice';
import { QcCheckList } from '@/components/inspection/qc-check-list';
import { RequestReQcButton } from '@/components/inspection/request-re-qc-button';
import { SerialNumberFields } from '@/components/inspection/serial-number-fields';
import { GradeBadge, StatusBadge, TradeTypeBadge } from '@/components/ui/badge';
import { InspectionGrade, TradeType, RmaStatus, ItemOwnership } from '@/types/domain';
import { generateBarcodeSvgString } from '@/lib/barcode';
import { errorMessage } from '@/lib/error-message';
import { PACKAGE_CONTENT_LABELS, PACKAGE_CONTENTS, type PackageContent } from '@/lib/package-content';
import { arrivalLabel, isReQcRound, itemOfForm, mainItemOf, qcFormName, recordOfForm } from '@/lib/qc-form-name';
import { arrivalsOfRound, type MergeTicket } from '@/lib/re-qc-coverage';
import { defaultReQcReason, type ReQcTarget } from '@/lib/re-qc-request';
import { INSTRUCTION_STATUS_LABELS } from '@/lib/rl-instruction';
import { sameStorageClaim, sameStorageProblem, type StorageClaim } from '@/lib/same-storage';
import { formatInspectedAt, printQcResultSlip } from '@/lib/qc-slip';
import { useFormDraft } from '@/lib/use-form-draft';
import {
  EXPIRY_DATE_RANGE,
  MAX_QC_PHOTOS,
  NORMAL_CHOICES,
  PACKAGE_CONTENT_FIELD,
  QC_CHECK_FIELDS,
  QC_PCS_FIELDS,
  QC_REQUIRED_FIELDS,
  SHIP_OUT_ACTION_CODES,
  asksPackageContent,
  createInspectionSchema,
  destinationLabel,
  gradeFromChecks,
  isPcsShort,
  packageContentProblem,
  qcChecksSchema,
  qcDraftSchema,
  systemQuantityOf,
  type QcDestination,
  type QcDraft,
  type StoredChecks,
} from '@/lib/qc-form';
import type { QtyWithPcs } from '@/lib/units';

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

export interface ReturnItemWithInspection extends QtyWithPcs {
  id: string;
  sku: string;
  productName: string;
  tradeType: TradeType;
  ownershipType: ItemOwnership;
  merchantName: string | null;
  conditionNotes: string | null;
  currentGrade: InspectionGrade | null;
  currentBinId: string | null;
  previousItemId?: string | null;
  /** Kedatangan yang membawa barang ini; null untuk kedatangan pertama. */
  arrivalId: string | null;
  packageContent: PackageContent | null;
  mergedIntoId: string | null;
  inspectionRecords?: InspectionRecordItem[];
}

export interface ShipmentWithInspection {
  id: string;
  shipmentSeq: number;
  reQcSeq: number;
  shipmentType: string;
  rlInstructionId?: string | null;
  /** Tiket QC ulang yang diminta dari form ini. */
  mergeTicket?: MergeTicket | null;
  /** Tiket asal putaran QC ulang. */
  rlInstruction?: {
    ticketNumber: string;
    returnItemId: string;
    reason: string | null;
    qcDoneAt?: string | Date | null;
    createdBy?: { name: string };
  } | null;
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
  investigations?: { status: string; openedAt?: string | Date; resolvedAt?: string | Date | null }[];
  _count?: { inspectionRecords: number };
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

/** Tujuan yang masih aktif di QC Configuration, atau null supaya petugas memilih ulang. */
function activeDestination(
  destination: QcDestination | null,
  categories: QcOptionItem[],
  actions: QcOptionItem[]
): QcDestination | null {
  if (destination?.type === 'STORAGE') return categories.some((c) => c.code === destination.categoryCode) ? destination : null;
  return actions.some((a) => a.code === destination?.actionCode) ? destination : null;
}

/** Isian awal: kosong, atau hasil QC yang sedang diubah. Isi per qty dan isi paketnya diteruskan dari hasil sebelumnya. */
function initialDraft(record: InspectionRecordItem | null, pcsPerQty: number | null, packageContent: PackageContent | null): QcDraft {
  const actionCode = SHIP_OUT_ACTION_CODES.find((c) => c === record?.qcActionCode);
  // "Kurang" yang otomatis karena isinya kurang bukan jawaban petugas, jadi ditanyakan lagi bila isinya dikoreksi.
  const autoIncomplete = record && record.physicalQuantity !== null && isPcsShort(record.physicalQuantity, record);
  return {
    choices: Object.fromEntries(
      QC_CHECK_FIELDS.flatMap(({ key }) =>
        record && record[key] !== null && !(key === 'isComplete' && autoIncomplete) ? [[key, record[key]]] : []
      )
    ),
    quantity: record?.physicalQuantity?.toString() ?? '',
    packageContent: record?.packageContent ?? packageContent,
    pcsPerQty: (record ? record.pcsPerQty : pcsPerQty)?.toString() ?? '',
    physicalPcs: record?.physicalPcs?.toString() ?? '',
    expiryDate: record?.expiryDate ? new Date(record.expiryDate).toISOString().slice(0, 10) : '',
    serialNumbers: record?.serialNumbers ?? [],
    notes: record?.physicalCondition ?? '',
    photoUrls: record?.photoUrls ?? [],
    destination: actionCode
      ? { type: 'SHIP_OUT', actionCode }
      : record?.qcCategoryCode
        ? { type: 'STORAGE', categoryCode: record.qcCategoryCode }
        : null,
  };
}

const toNumber = (text: string) => (text.trim() === '' ? null : Number(text));

/** Pesan pertama per isian, dengan kunci nama isiannya. */
function fieldErrors(input: unknown): Record<string, string> {
  const parsed = createInspectionSchema.safeParse(input);
  const errors: Record<string, string> = {};
  for (const issue of parsed.error?.issues ?? []) {
    errors[String(issue.path[0] === 'checks' ? issue.path[1] : issue.path[0])] ??= issue.message;
  }
  return errors;
}

const IDENTITY_KEYS = ['matchesSystem', 'goodsType'];
const IDENTITY_FIELDS = QC_CHECK_FIELDS.filter((f) => IDENTITY_KEYS.includes(f.key));
const PHYSICAL_FIELDS = QC_CHECK_FIELDS.filter((f) => !IDENTITY_KEYS.includes(f.key));
const CHECK_HINTS: Partial<Record<(typeof QC_CHECK_FIELDS)[number]['key'], string>> = {
  matchesSystem: 'SKU, warna, dan varian cocok dengan pesanan',
  goodsType: 'Kategori klasifikasi retur gudang',
  matchesDescription: 'Temuan QC cocok dengan keterangan retur pembeli',
};

const arrivedAt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

const optionClass = (selected: boolean) =>
  clsx(
    'inline-flex items-center rounded-lg border text-sm font-medium cursor-pointer transition-colors has-focus-visible:ring-2 has-focus-visible:ring-[#0A66C2]',
    selected ? 'border-[#0A66C2] bg-blue-50 text-[#0A66C2]' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
  );

function FieldError({ message }: { message?: string }) {
  return message ? <p role="alert" className="mt-2 text-xs font-medium text-rose-700">{message}</p> : null;
}

const cardClass = 'p-5 sm:p-6 rounded-xl bg-white border border-slate-200 shadow-2xs';

function Section({
  title,
  description,
  hint,
  children,
}: {
  title: string;
  description?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cardClass}>
      <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          {description && <p className="mt-0.5 text-[13px] text-slate-600">{description}</p>}
        </div>
        {hint && <span className="shrink-0 text-xs font-medium text-slate-600">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/** Satu baris pertanyaan: label di kiri, isian di kanan, dan turun ke bawah label di layar sempit. */
function Row({ label, hint, children }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
      <div className="flex-1 basis-28">
        <div className="text-sm font-semibold text-slate-900">{label}</div>
        {hint && <div className="mt-1 text-[13px] text-slate-600">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-slate-600">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-slate-900 wrap-anywhere">{children}</dd>
    </div>
  );
}

/** Alasan QC ulang dan hasil QC terakhir, supaya fisik barang bisa dicocokkan dengan data sistem (Issue #113). */
function ReQcComparison({
  order,
  item,
  round,
  included,
}: {
  order: ReturnOrderWithItems;
  item: ReturnItemWithInspection;
  round: ShipmentWithInspection;
  /** Kedatangan lain yang barangnya disatukan di form ini. */
  included: ShipmentWithInspection[];
}) {
  const sentAt = new Date(round.qcHandoverAt ?? round.handoverAt);
  const previous = item.inspectionRecords?.find((r) => r.shipmentId !== round.id && new Date(r.inspectedAt) <= sentAt);
  const previousForm = previous && qcFormName(order.shipments?.find((s) => s.id === previous.shipmentId));
  return (
    <section aria-label="Pembanding QC ulang" className={clsx(cardClass, 'space-y-4 text-[13px]')}>
      <div className="px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200">
        <p className="text-xs text-amber-900">
          Alasan QC Ulang{round.rlInstruction?.createdBy && ` · diminta ${round.rlInstruction.createdBy.name}`}
        </p>
        <p className="mt-0.5 font-semibold text-slate-900 wrap-anywhere">{round.rlInstruction?.reason || '—'}</p>
        {round.rlInstruction && <p className="mt-0.5 font-mono text-xs text-slate-600">{round.rlInstruction.ticketNumber}</p>}
      </div>
      {included.length > 0 && (
        <div className="px-3 py-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900">
          <p className="font-semibold">Disatukan dengan</p>
          <ul className="mt-0.5">
            {included.map((s) => (
              <li key={s.id}>{arrivalLabel(s)} · <span className="font-mono">{s.trackingNumber}</span></li>
            ))}
          </ul>
          <p className="mt-1 text-xs">Hasil di form ini berlaku untuk semuanya. Formnya tidak perlu diisi lagi.</p>
        </div>
      )}
      {previous ? (
        <details open className="group">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">
            Hasil QC terakhir: {destinationLabel(previous)}
            <span className="block mt-0.5 text-xs font-normal text-slate-600">
              {previousForm} · {formatInspectedAt(previous.inspectedAt)} · {previous.inspector?.name ?? '—'}
            </span>
          </summary>
          <div className="mt-3 space-y-3">
            <GradeBadge grade={previous.grade} />
            <QcCheckList record={previous} />
            <p className="wrap-anywhere"><span className="text-slate-600">Catatan:</span> {previous.physicalCondition || '—'}</p>
            {previous.photoUrls && previous.photoUrls.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {previous.photoUrls.map((url, i) => (
                  <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block w-20 h-20 rounded-lg border border-slate-200 overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element -- foto QC lokal */}
                    <img src={url} alt={`Foto QC terakhir ${i + 1}`} className="w-full h-full object-cover" />
                  </a>
                ))}
              </div>
            )}
          </div>
        </details>
      ) : (
        <p className="text-slate-600">Belum ada hasil QC sebelumnya.</p>
      )}
    </section>
  );
}

interface ShipmentQcFormCardProps {
  order: ReturnOrderWithItems;
  /** Kosong untuk paket susulan yang belum dinilai; barisnya dibuat saat hasilnya disimpan (Issue #139). */
  item: ReturnItemWithInspection | undefined;
  shipment: ShipmentWithInspection | null;
  qcCategories: QcOptionItem[];
  qcActions: QcOptionItem[];
  /** Pemeriksaan baru: hasil sebelumnya tidak dipakai sebagai isian awal. */
  startBlank?: boolean;
  /** Barang lain dari RMA ini yang bisa diminta turun dari rak. */
  reQcTargets?: ReQcTarget[];
  storageClaims?: StorageClaim[];
  /** Halaman tujuan setelah hasil disimpan. */
  returnHref: string;
  /** Pemilik draft isian. `null` untuk form terkunci, yang isiannya tidak disimpan. */
  draftOwnerId: string | null;
}

export function ShipmentQcFormCard({
  order,
  item: ownItem,
  shipment,
  qcCategories,
  qcActions,
  startBlank = false,
  reQcTargets = [],
  storageClaims = [],
  returnHref,
  draftOwnerId,
}: ShipmentQcFormCardProps) {
  const router = useRouter();
  const formId = useId();
  const expiryRef = useRef<HTMLInputElement>(null);
  const isReQc = isReQcRound(shipment);
  const included = shipment ? arrivalsOfRound(shipment, order.shipments ?? []) : [];
  /** Paket susulan yang belum dinilai memakai SKU dan nama produk barang pertama. */
  const item = (ownItem ?? mainItemOf(order.returnItems))!;
  const asksContent = asksPackageContent(ownItem, shipment);
  const latestRec = recordOfForm(ownItem, shipment);
  const existingRec = startBlank ? null : latestRec;
  /** Paket susulan bisa berisi sebagian saja, jadi qty-nya tidak dibandingkan dengan sistem. */
  const systemQuantity = ownItem ? systemQuantityOf(ownItem, ownItem.inspectionRecords ?? []) : null;

  const withActiveDestination = (draft: QcDraft): QcDraft => ({
    ...draft,
    destination: activeDestination(draft.destination, qcCategories, qcActions),
  });
  const { values, setValues, restored, reset, discard } = useFormDraft<QcDraft>({
    key: draftOwnerId && `wrms_qc_form_${draftOwnerId}_${ownItem?.id ?? 'new'}_${shipment?.id ?? 'none'}`,
    // Draft dari sebelum hasil QC terakhir, atau dari mode Edit saat ini QC ulang, tidak dipakai.
    base: `${startBlank ? 'new' : 'edit'}:${latestRec?.id ?? ''}`,
    initial: () =>
      withActiveDestination(
        initialDraft(existingRec, item.inspectionRecords?.[0]?.pcsPerQty ?? null, ownItem?.packageContent ?? null)
      ),
    parse: (saved) => {
      const draft = qcDraftSchema.safeParse(saved);
      return draft.success ? withActiveDestination(draft.data) : null;
    },
  });
  const { quantity, packageContent, expiryDate, serialNumbers, notes, photoUrls, destination } = values;
  const update = (patch: Partial<QcDraft>) => setValues((prev) => ({ ...prev, ...patch }));

  const [pcsOpened, setPcsOpened] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [photoError, setPhotoError] = useState('');

  const pcs = { pcsPerQty: toNumber(values.pcsPerQty), physicalPcs: toNumber(values.physicalPcs) };
  const pcsRecorded = pcs.pcsPerQty !== null || pcs.physicalPcs !== null;
  const showPcs = pcsOpened || pcsRecorded;
  /** Isi yang kurang mengunci Kelengkapan ke "Kurang". Jawaban petugas tetap disimpan untuk dipakai lagi. */
  const pcsShort = isPcsShort(Number(quantity), pcs);
  const choices = pcsShort ? { ...values.choices, isComplete: false } : values.choices;
  const checks = { ...choices, physicalQuantity: toNumber(quantity) };
  const payload = {
    returnItemId: item.id,
    shipmentId: shipment?.id,
    packageContent: asksContent ? packageContent : null,
    checks,
    ...pcs,
    expiryDate: (choices.goodsType === 'CG' && expiryDate) || null,
    serialNumbers: choices.goodsType === 'NCG' ? serialNumbers : [],
    notes,
    photoUrls,
    destination,
    includedArrivalIds: included.map((s) => s.id),
  };
  const contentProblem = packageContentProblem(asksContent, packageContent);
  const errors: Record<string, string> = { ...fieldErrors(payload), ...(contentProblem ? { packageContent: contentProblem } : {}) };
  const requiredFields = [...(asksContent ? [PACKAGE_CONTENT_FIELD] : []), QC_REQUIRED_FIELDS[0], ...(pcsRecorded ? QC_PCS_FIELDS : []), ...QC_REQUIRED_FIELDS.slice(1)];
  const missing = requiredFields.filter(({ key }) => key in errors);
  const requiredCount = requiredFields.length;
  const doneCount = requiredCount - missing.length;
  const completeChecks = qcChecksSchema.safeParse(checks);
  const quantityGap = quantity.trim() && !errors.physicalQuantity && systemQuantity !== null ? Number(quantity) - systemQuantity : 0;

  const parcel = shipment ?? { ...order, handoverAt: order.handoverAt ?? order.receivedAt };
  /** Barang lain dari RMA ini di jenis storage yang dipilih. Hasilnya baru bisa disimpan setelah keduanya disatukan. */
  const sameStorage =
    draftOwnerId && destination?.type === 'STORAGE'
      ? sameStorageClaim(storageClaims, qcCategories.find((c) => c.code === destination.categoryCode)?.defaultBinType, {
          itemIds: [ownItem?.id, ...included.map((s) => itemOfForm(order.returnItems, s)?.id)],
          arrivalId: ownItem ? ownItem.arrivalId : (shipment?.id ?? null),
        })
      : null;
  const sameStorageTarget = sameStorage?.binCode ? reQcTargets.find((t) => t.returnItemId === sameStorage.itemId) : undefined;
  const reasonFor = (target: ReQcTarget) =>
    defaultReQcReason(parcel.trackingNumber, {
      content: packageContent && PACKAGE_CONTENT_LABELS[packageContent],
      quantity,
      storage: target.place,
      notes,
    });
  /** Permintaan sebelumnya yang ditolak SC atau dibatalkan RL, jadi form ini dibuka lagi. */
  const refused = shipment?.mergeTicket && ['REJECTED', 'CANCELLED'].includes(shipment.mergeTicket.status) ? shipment.mergeTicket : null;

  const expectedPcs =
    pcs.pcsPerQty !== null && !errors.pcsPerQty && !errors.physicalQuantity ? Number(quantity) * pcs.pcsPerQty : null;
  const pcsDifference = expectedPcs !== null && pcs.physicalPcs !== null ? pcs.physicalPcs - expectedPcs : 0;

  const stepQuantity = (step: number) =>
    setValues((prev) => ({ ...prev, quantity: String(Math.min(9999, Math.max(1, Math.trunc(Number(prev.quantity)) + step))) }));

  const canFillNormal =
    (systemQuantity !== null && !quantity.trim()) ||
    Object.keys(NORMAL_CHOICES).some((key) => !(key in choices)) ||
    (expectedPcs !== null && pcs.physicalPcs === null);
  /** Hanya mengisi yang masih kosong, supaya temuan yang sudah dicatat tidak tertimpa. */
  const fillNormal = () =>
    setValues((prev) => {
      // Qty paket susulan tidak ada di sistem, jadi tetap dihitung petugas.
      const filledQuantity = prev.quantity.trim() || (systemQuantity?.toString() ?? '');
      const fullPcs = filledQuantity && pcs.pcsPerQty !== null && !errors.pcsPerQty ? String(Number(filledQuantity) * pcs.pcsPerQty) : '';
      return {
        ...prev,
        quantity: filledQuantity,
        physicalPcs: prev.physicalPcs.trim() || fullPcs,
        choices: { ...NORMAL_CHOICES, ...prev.choices },
      };
    });

  const uploadPhotos = async (files: File[]) => {
    if (files.length === 0) return;
    if (photoUrls.length + files.length > MAX_QC_PHOTOS) {
      setPhotoError(`Maksimal ${MAX_QC_PHOTOS} foto per pemeriksaan QC.`);
      return;
    }
    setUploading(true);
    setPhotoError('');
    // Satu foto yang gagal tidak membatalkan foto lainnya.
    const failed: string[] = [];
    for (const file of files) {
      try {
        const body = new FormData();
        body.append('file', file);
        const res = await fetch('/api/upload', { method: 'POST', body });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        setValues((prev) => ({ ...prev, photoUrls: [...prev.photoUrls, json.url] }));
      } catch (err) {
        failed.push(`${file.name} (${errorMessage(err, 'gagal diunggah')})`);
      }
    }
    if (failed.length > 0) setPhotoError(`Foto gagal diunggah: ${failed.join(', ')}`);
    setUploading(false);
  };

  const handleSubmit = async () => {
    setFormError('');
    // Tanggal yang baru terisi sebagian terbaca kosong, jadi dicek langsung di kolomnya.
    if (expiryRef.current?.validity.badInput) {
      setFormError('Tanggal expired belum lengkap. Lengkapi atau kosongkan.');
      return;
    }
    if (Object.keys(errors).length > 0 || sameStorage) return;

    setSubmitting(true);
    try {
      const res = await fetch('/api/inspection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan hasil QC.');
      discard();
      // Tombol tetap terkunci sampai pindah halaman supaya hasilnya tidak terkirim dua kali.
      router.push(returnHref);
      router.refresh();
    } catch (err) {
      setFormError(errorMessage(err, 'Terjadi kesalahan sistem.'));
      setSubmitting(false);
    }
  };

  const startOver = () => {
    reset();
    setFormError('');
    setPhotoError('');
  };

  const destinationOption = (option: QcOptionItem, value: QcDestination, selected: boolean) => (
    <label key={option.id} className={clsx(optionClass(selected), 'min-h-11 px-4 py-2')}>
      <input
        type="radio"
        name={`${formId}-destination`}
        checked={selected}
        onChange={() => update({ destination: value })}
        className="sr-only"
      />
      {option.label}
    </label>
  );

  const checkRow = ({ key, label, options }: (typeof QC_CHECK_FIELDS)[number]) => {
    const locked = key === 'isComplete' && pcsShort;
    return (
      <Row
        key={key}
        label={<span id={`${formId}-${key}`}>{label}</span>}
        hint={locked ? 'Otomatis Kurang karena isinya kurang.' : CHECK_HINTS[key]}
      >
        <div role="radiogroup" aria-labelledby={`${formId}-${key}`} className="flex flex-wrap gap-2">
          {options.map((option) => {
            const selected = choices[key] === option.value;
            return (
              <label key={option.label} className={clsx(optionClass(selected), 'h-10 px-4', locked && 'opacity-60 pointer-events-none')}>
                <input
                  type="radio"
                  name={`${formId}-${key}`}
                  checked={selected}
                  disabled={locked}
                  onChange={() => setValues((prev) => ({ ...prev, choices: { ...prev.choices, [key]: option.value } }))}
                  className="sr-only"
                />
                {option.label}
              </label>
            );
          })}
        </div>
      </Row>
    );
  };

  const stepButtonClass =
    'w-10 inline-flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:text-slate-300 disabled:hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A66C2]';

  /** Sisa isian, supaya petugas tahu kenapa tombol Simpan belum bisa ditekan. */
  const saveHint = uploading
    ? 'Menunggu foto selesai diunggah.'
    : missing.length > 3
      ? `Lengkapi ${missing.length} poin wajib lainnya untuk menyimpan.`
      : missing.length > 0
        ? `Belum terisi: ${missing.map((f) => f.label).join(', ')}.`
        : Object.keys(errors).length > 0
          ? 'Perbaiki isian yang bertanda merah untuk menyimpan.'
          : sameStorage
            ? 'RMA ini sudah ada di storage itu. Satukan lewat QC Ulang dulu.'
            : null;

  return (
    <div data-sticky-panel className="@container space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ShieldCheck className="w-6 h-6 text-[#0A66C2]" />
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
            {shipment ? qcFormName(shipment) : 'Form QC'}
          </h2>
          <span
            className={clsx(
              'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium',
              existingRec ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
            )}
          >
            <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-current" />
            {existingRec ? destinationLabel(existingRec) : startBlank && order.needsReQc ? 'QC ulang' : 'Belum di-QC'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Yang dicetak selalu hasil tersimpan, bukan isian yang belum disimpan. */}
          {existingRec && (
            <Button
              type="button"
              variant="outline"
              onClick={() => printQcResultSlip({ ...existingRec, shipment, item, order })}
              className="h-10 gap-2 rounded-lg text-sm font-medium"
            >
              <Printer className="w-4 h-4 text-[#0A66C2]" />
              Print Form
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={fillNormal}
            disabled={!canFillNormal}
            className="h-10 gap-2 rounded-lg text-sm font-medium"
          >
            <CheckCheck className="w-4 h-4 text-[#0A66C2]" />
            Isi semua normal
          </Button>
        </div>
      </div>

      {restored && <DraftNotice onStartOver={startOver} disabled={uploading || submitting} />}

      <div className="grid gap-6 items-start @[52rem]:grid-cols-[minmax(0,1fr)_minmax(20rem,32%)]">
        <div className="min-w-0 space-y-6">
          {isReQc && <ReQcComparison order={order} item={item} round={shipment!} included={included} />}
          {shipment && reQcTargets.length > 0 && (
            <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-[13px] text-blue-900 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-[#0A66C2] shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p>
                  <strong>Barang lain dari RMA ini masih di gudang</strong> ({reQcTargets.map((t) => `${t.arrival}: ${t.place}, ${t.quantity} qty`).join('; ')}).
                  Kalau perlu diperiksa atau disatukan dengan paket ini, minta QC Ulang. Kalau tidak, isi form di bawah untuk paket ini saja.
                </p>
                {refused && (
                  <p className="font-medium text-rose-700">
                    Tiket {refused.ticketNumber} {INSTRUCTION_STATUS_LABELS[refused.status].toLowerCase()}
                    {refused.rejectReason ? `: ${refused.rejectReason}` : '.'}
                  </p>
                )}
                <RequestReQcButton
                  shipmentId={shipment.id}
                  rmaNumber={order.rmaNumber}
                  targets={reQcTargets}
                  reasonFor={reasonFor}
                  onRequested={() => router.refresh()}
                />
              </div>
            </div>
          )}
          <Section
            title="1. Identitas & Kuantitas Barang"
            description="Cocokkan jumlah fisik dan tipe barang terhadap data sistem"
            hint="Wajib diisi"
          >
            <div className="divide-y divide-slate-200 -mb-4">
              {asksContent && (
                <Row label={<span id={`${formId}-content`}>{PACKAGE_CONTENT_FIELD.label}</span>} hint="Supaya SC, RL, dan Packer tahu barang apa yang mereka pegang">
                  <div role="radiogroup" aria-labelledby={`${formId}-content`} className="flex flex-wrap gap-2">
                    {PACKAGE_CONTENTS.map((content) => (
                      <label key={content} className={clsx(optionClass(packageContent === content), 'h-10 px-4')}>
                        <input
                          type="radio"
                          name={`${formId}-content`}
                          checked={packageContent === content}
                          onChange={() => update({ packageContent: content })}
                          className="sr-only"
                        />
                        {PACKAGE_CONTENT_LABELS[content]}
                      </label>
                    ))}
                  </div>
                </Row>
              )}

              <Row
                label={
                  <label htmlFor={`${formId}-qty`}>
                    {included.length > 0 ? 'Qty fisik total' : 'Qty fisik'}
                  </label>
                }
                hint={
                  quantityGap !== 0 ? (
                    <span className="font-semibold text-amber-800">
                      Qty {quantityGap > 0 ? 'lebih' : 'kurang'} {Math.abs(quantityGap)} qty dari sistem.
                    </span>
                  ) : included.length > 0 ? (
                    'Hitung semua barang yang disatukan.'
                  ) : systemQuantity === null ? (
                    'Hitung barang di paket ini saja.'
                  ) : (
                    `Target di sistem: ${systemQuantity} qty`
                  )
                }
              >
                <div>
                  <div className="flex items-center gap-2.5 text-[13px] text-slate-600">
                    <div className="flex h-10 rounded-lg border border-slate-300 bg-white overflow-hidden divide-x divide-slate-300">
                      <button
                        type="button"
                        aria-label="Kurangi qty"
                        disabled={!(Number(quantity) > 1)}
                        onClick={() => stepQuantity(-1)}
                        className={stepButtonClass}
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <input
                        id={`${formId}-qty`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={9999}
                        placeholder="0"
                        value={quantity}
                        onChange={(e) => update({ quantity: e.target.value })}
                        className="w-16 text-center font-mono text-sm text-slate-900 placeholder:text-slate-400 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none focus:outline-hidden focus:ring-2 focus:ring-inset focus:ring-[#0A66C2]"
                      />
                      <button
                        type="button"
                        aria-label="Tambah qty"
                        disabled={Number(quantity) >= 9999}
                        onClick={() => stepQuantity(1)}
                        className={stepButtonClass}
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    {systemQuantity !== null && <span>dari {systemQuantity} qty di sistem</span>}
                  </div>
                  {quantity.trim() && <FieldError message={errors.physicalQuantity} />}
                  {!showPcs && (
                    <button
                      type="button"
                      onClick={() => setPcsOpened(true)}
                      className="mt-2 inline-flex items-center gap-1 rounded text-[13px] font-medium text-[#0A66C2] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A66C2]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Isi per qty lebih dari 1 pcs
                    </button>
                  )}
                </div>
              </Row>

              {showPcs && (
                <Row
                  label={<>Isi (pcs) <span className="font-normal text-slate-500">(opsional)</span></>}
                  hint={
                    pcsDifference !== 0 ? (
                      <span className="font-semibold text-amber-800">
                        {pcsDifference > 0 ? 'Lebih' : 'Kurang'} {Math.abs(pcsDifference)} pcs dari {expectedPcs}.
                      </span>
                    ) : expectedPcs !== null ? (
                      `Seharusnya ${expectedPcs} pcs untuk ${Number(quantity)} qty.`
                    ) : (
                      'Contoh: 1 box berisi 12 pcs. Lihat nama produknya.'
                    )
                  }
                >
                  <div>
                    <div className="flex flex-wrap items-end gap-3 text-[13px] text-slate-600">
                      {QC_PCS_FIELDS.map(({ key, label }) => (
                        <label key={key} className="space-y-1">
                          <span className="block">{label}{key === 'pcsPerQty' && ' (seharusnya)'}</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={key === 'pcsPerQty' ? 2 : 1}
                            autoFocus={pcsOpened && key === 'pcsPerQty'}
                            value={values[key]}
                            onChange={(e) => update({ [key]: e.target.value })}
                            className="block w-36 h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                          />
                        </label>
                      ))}
                      <button
                        type="button"
                        aria-label="Hapus isian pcs"
                        onClick={() => {
                          setPcsOpened(false);
                          update({ pcsPerQty: '', physicalPcs: '' });
                        }}
                        className="h-10 px-2 inline-flex items-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A66C2]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {included.length > 0 && <p className="mt-2 text-[13px] text-slate-600">Hitung pcs semua barang yang disatukan.</p>}
                    {QC_PCS_FIELDS.map(({ key }) => values[key].trim() && <FieldError key={key} message={errors[key]} />)}
                  </div>
                </Row>
              )}

              {IDENTITY_FIELDS.map(checkRow)}

              {choices.goodsType === 'CG' && (
                <Row
                  label={
                    <label htmlFor={`${formId}-expiry`}>
                      Tanggal expired <span className="font-normal text-slate-500">(opsional)</span>
                    </label>
                  }
                >
                  <div>
                    <input
                      ref={expiryRef}
                      id={`${formId}-expiry`}
                      type="date"
                      {...EXPIRY_DATE_RANGE}
                      value={expiryDate}
                      onChange={(e) => update({ expiryDate: e.target.value })}
                      className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0A66C2]"
                    />
                    <FieldError message={errors.expiryDate} />
                  </div>
                </Row>
              )}
              {choices.goodsType === 'NCG' && (
                <div className="py-4">
                  <SerialNumberFields values={serialNumbers} onChange={(codes) => update({ serialNumbers: codes })} />
                  <FieldError message={errors.serialNumbers} />
                </div>
              )}
            </div>
          </Section>

          <Section
            title="2. Inspeksi Fisik & Fungsi"
            description="Periksa kemasan, fisik unit, kelengkapan, dan kesesuaian keluhan"
            hint={`${PHYSICAL_FIELDS.length} poin wajib`}
          >
            <div className="divide-y divide-slate-200 -mb-4">{PHYSICAL_FIELDS.map(checkRow)}</div>
          </Section>

          <Section
            title="3. Catatan"
            description="Wajib diisi. Tulis ketidaksesuaian atau kondisi barangnya"
            hint={`${notes.length}/500`}
          >
            <textarea
              aria-label="Catatan QC"
              value={notes}
              onChange={(e) => update({ notes: e.target.value })}
              rows={3}
              maxLength={500}
              placeholder="Contoh: warna yang datang hitam, di pesanan putih. Charger tidak ada."
              className="block w-full mt-4 px-4 py-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-[#0A66C2] focus:outline-hidden"
            />
          </Section>

          <Section
            title="4. Foto"
            description="Minimal 1 foto. JPG, PNG, atau WebP, maks. 5 MB per foto"
            hint={`${photoUrls.length}/${MAX_QC_PHOTOS} foto`}
          >
            <label
              className={clsx(
                'mt-4 flex items-center justify-center gap-2 px-4 py-5 rounded-lg border border-dashed text-sm font-medium has-focus-visible:ring-2 has-focus-visible:ring-[#0A66C2]',
                uploading || photoUrls.length >= MAX_QC_PHOTOS
                  ? 'border-slate-300 bg-slate-50 text-slate-500'
                  : 'border-[#0A66C2] bg-blue-50/50 text-[#0A66C2] cursor-pointer hover:bg-blue-50'
              )}
            >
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
            <FieldError message={photoError} />

            {photoUrls.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mt-4">
                {photoUrls.map((url, idx) => (
                  <div
                    key={url}
                    className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-square"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- foto QC lokal */}
                    <img src={url} alt={`Foto QC ${idx + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setValues((prev) => ({ ...prev, photoUrls: prev.photoUrls.filter((u) => u !== url) }))}
                      aria-label={`Hapus foto ${idx + 1}`}
                      className="absolute top-1.5 right-1.5 p-1 rounded-full bg-rose-600 text-white shadow-xs"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="5. Barang mau ke mana?" hint="Pilih satu">
            <fieldset className="min-w-0 mt-4">
              <legend className="mb-2 text-sm font-semibold text-slate-900">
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
              {sameStorage && (
                <div role="alert" className="mt-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-[13px] text-amber-900 space-y-2">
                  <p className="font-medium">{sameStorageProblem(order.rmaNumber, sameStorage)}</p>
                  {shipment && sameStorageTarget && (
                    <RequestReQcButton
                      shipmentId={shipment.id}
                      rmaNumber={order.rmaNumber}
                      targets={[sameStorageTarget]}
                      reasonFor={reasonFor}
                      onRequested={() => router.refresh()}
                    />
                  )}
                </div>
              )}
            </fieldset>
            <fieldset className="min-w-0 mt-5">
              <legend className="mb-2 text-sm font-semibold text-slate-900">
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
          </Section>
        </div>

        {/*
          Layar lebar: satu kartu sticky. top-22 = tinggi header (h-16) + jarak 1,5rem. Di layar pendek hanya info
          paketnya yang di-scroll, supaya tombol Simpan tetap terlihat.
          Layar sempit: `contents` memecahnya jadi dua kartu, info paket di atas form dan tombol Simpan di bawah.
        */}
        <aside
          aria-label="Ringkasan Paket"
          className="contents text-[13px] @[52rem]:flex @[52rem]:flex-col @[52rem]:sticky top-22 @[52rem]:max-h-[calc(100dvh-7rem)] @[52rem]:overflow-hidden @[52rem]:rounded-xl @[52rem]:bg-white @[52rem]:border @[52rem]:border-slate-200 @[52rem]:shadow-2xs"
        >
          <div
            className={clsx(
              cardClass,
              'order-first space-y-4 @[52rem]:min-h-0 @[52rem]:overflow-y-auto @[52rem]:border-0 @[52rem]:rounded-none @[52rem]:shadow-none @[52rem]:pb-4'
            )}
          >
            <div className="space-y-2.5 pb-3 border-b border-slate-200">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-slate-900">Ringkasan Paket</h3>
                <span aria-hidden className="px-2.5 py-0.5 rounded-full bg-slate-100 font-mono text-xs font-medium text-slate-700">
                  {doneCount}/{requiredCount}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <TradeTypeBadge type={order.tradeType} merchantName={item.merchantName} />
                <StatusBadge status={order.status} />
              </div>
            </div>

            <div className="flex flex-col items-center gap-1.5 p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div
                className="max-w-full [&>svg]:max-w-full"
                dangerouslySetInnerHTML={{ __html: generateBarcodeSvgString(order.rmaNumber, { height: 36, barWidth: 1.5 }) }}
              />
              <span className="font-mono text-sm font-medium text-slate-900">{order.rmaNumber}</span>
            </div>

            <div>
              <p className="text-sm font-semibold text-slate-900 wrap-anywhere">{item.productName}</p>
              <p className="mt-0.5 font-mono text-slate-600 wrap-anywhere">{item.sku}</p>
            </div>

            <div className="px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200">
              <p className="text-xs text-amber-900">Alasan retur customer</p>
              <p className="mt-0.5 font-semibold text-slate-900 wrap-anywhere">{order.notes || '—'}</p>
            </div>

            <dl className="space-y-2">
              {systemQuantity !== null && <SummaryRow label="Qty di sistem">{systemQuantity} qty</SummaryRow>}
              <SummaryRow label="No. Order Id-item">
                <span className="font-mono">{order.orderItemId || '—'}</span>
              </SummaryRow>
              <SummaryRow label="No. Resi">
                <span className="block font-mono">{parcel.trackingNumber}</span>
                <span className="block font-normal text-slate-600">{parcel.courierName}</span>
              </SummaryRow>
              {!isReQc && <SummaryRow label="Jumlah Koli">{koliLabel(parcel)}</SummaryRow>}
              <SummaryRow label={isReQc ? 'Diserahkan SC' : 'Waktu Tiba'}>{arrivedAt.format(new Date(parcel.handoverAt))}</SummaryRow>
              {completeChecks.success && (
                <SummaryRow label="Grade dari hasil cek">
                  <GradeBadge grade={gradeFromChecks(completeChecks.data, systemQuantity, pcs)} />
                </SummaryRow>
              )}
            </dl>
          </div>

          <div
            className={clsx(
              cardClass,
              'order-last space-y-4 @[52rem]:shrink-0 @[52rem]:border-x-0 @[52rem]:border-b-0 @[52rem]:rounded-none @[52rem]:shadow-none @[52rem]:pt-4'
            )}
          >
            <div className="space-y-2">
              <div className="flex justify-between gap-4">
                <span id={`${formId}-progress`} className="text-slate-600">Kelengkapan QC</span>
                <span className="font-medium text-[#0A66C2]">{doneCount} dari {requiredCount} poin</span>
              </div>
              <div
                role="progressbar"
                aria-labelledby={`${formId}-progress`}
                aria-valuemin={0}
                aria-valuemax={requiredCount}
                aria-valuenow={doneCount}
                className="h-2 rounded-full bg-slate-100 overflow-hidden"
              >
                <div
                  className="h-full rounded-full bg-[#0A66C2] transition-[width]"
                  style={{ width: `${(doneCount / requiredCount) * 100}%` }}
                />
              </div>
            </div>

            <div className="space-y-2.5">
              {formError && (
                <p role="alert" className="flex items-start gap-2 text-xs font-medium text-rose-700">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {formError}
                </p>
              )}
              <Button
                size="lg"
                onClick={handleSubmit}
                disabled={saveHint !== null}
                isLoading={submitting}
                className="w-full gap-2 rounded-lg"
              >
                <CheckCircle2 className="w-4 h-4" />
                {existingRec ? 'Update hasil QC' : 'Simpan hasil QC'}
              </Button>
              {saveHint && <p className="text-center text-xs text-slate-600">{saveHint}</p>}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
