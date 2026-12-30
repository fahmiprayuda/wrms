import React from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import {
  Archive,
  ArrowRight,
  CircleCheck,
  ClipboardCheck,
  ClipboardPaste,
  Clock,
  FileQuestion,
  FileText,
  Forward,
  Gavel,
  Inbox,
  ListChecks,
  LockOpen,
  MapPinOff,
  PackageCheck,
  PackageOpen,
  PackageSearch,
  Replace,
  Scale,
  ScanBarcode,
  Send,
  Ticket,
  Truck,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import { agoLabel } from '@/lib/age';
import type { TaskGroup, TaskKey, TaskRow, TaskSummary } from '@/lib/tasks';

/**
 * Font dan `@container`-nya ada di halaman Task. Susunannya mengikuti lebar isi halaman, bukan lebar layar,
 * karena sidebar selalu terbuka.
 */
const MONO = 'font-(family-name:--font-task-mono)';

const ICONS: Record<TaskKey, LucideIcon> = {
  REJECTION_DECISION: Gavel,
  BAC_NUMBER: FileQuestion,
  INBOUND_HANDOVER: Forward,
  PRINT_SLIP: FileText,
  SC_CHECKLIST: ClipboardCheck,
  SC_DISCREPANCY: Scale,
  PUTAWAY: Warehouse,
  TICKET_NEW: Ticket,
  TICKET_READY: PackageOpen,
  MISSING_ON_RACK: MapPinOff,
  PACKER_RECEIPT: Inbox,
  PACKING: PackageCheck,
  PACKED: Forward,
  OUTBOUND_RECEIPT: Inbox,
  COURIER_HANDOVER: Truck,
  HOLD_RELEASE: LockOpen,
  QC_SCAN: ScanBarcode,
  QC_COMPLETE: CircleCheck,
  QC_QUEUE: ListChecks,
  QC_TO_SC: ClipboardPaste,
  QC_TO_PACKER: Send,
  QC_INVESTIGATION: PackageSearch,
  RL_WAITING: FileText,
  RL_HOLD_MISMATCH: Replace,
};

function SummaryCard({ title, value, note, icon: Icon, tone, small = false }: {
  title: string;
  value: React.ReactNode;
  note: string;
  icon: LucideIcon;
  tone: string;
  /** Untuk isi berupa kalimat, supaya muat sebaris dengan keterangannya. */
  small?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-[#E1E2EB] bg-white p-6">
      <dt className="flex items-center justify-between gap-3 text-[13px] font-medium text-[#434655]">
        {title}
        <span className={clsx('grid place-items-center w-8 h-8 shrink-0 rounded-xl', tone)}>
          <Icon aria-hidden className="w-4 h-4" />
        </span>
      </dt>
      <dd className="mt-2 flex flex-wrap items-baseline gap-x-2">
        <span className={clsx(MONO, 'leading-9 font-bold tracking-tight', small ? 'text-xl' : 'text-[28px]')}>{value}</span>
        <span className="text-[13px] text-[#434655]">{note}</span>
      </dd>
    </div>
  );
}

export function TaskSummaryCards({ summary, finishedToday, now }: { summary: TaskSummary; finishedToday: number; now: Date }) {
  const { total, oldest } = summary;
  return (
    <dl className="grid grid-cols-1 @2xl:grid-cols-3 gap-4">
      <SummaryCard title="Total Antrean" value={total} note="tugas menunggu" icon={Archive} tone="bg-[#E0E1F4] text-[#0037B0]" />
      <SummaryCard
        title="Menunggu Terlama"
        value={oldest ? agoLabel(oldest.since, now) : '-'}
        note={oldest?.label ?? (total === 0 ? 'tidak ada antrean' : 'waktunya tidak tercatat')}
        small
        icon={Clock}
        tone="bg-[#82F5C1] text-[#003825]"
      />
      <SummaryCard title="Selesai Hari Ini" value={finishedToday} note="pekerjaan" icon={CircleCheck} tone="bg-[#F2F4F6] text-[#434655]" />
    </dl>
  );
}

function TaskLink({ task, now }: { task: TaskRow; now: Date }) {
  const Icon = ICONS[task.key];
  return (
    <Link
      href={task.href}
      className="group flex flex-wrap @xl:flex-nowrap items-center gap-4 rounded-2xl border border-[#E1E2EB] bg-white p-5 @xl:p-6 transition-colors hover:border-[#0037B0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0037B0]"
    >
      <span className="grid place-items-center w-12 h-12 shrink-0 rounded-xl bg-[#E0E1F4] text-[#0037B0]">
        <Icon aria-hidden className="w-5 h-5" />
      </span>
      <span className="min-w-0 flex-1 basis-48">
        <span className="block text-[17px] leading-6 font-semibold">{task.label}</span>
        <span className="block mt-0.5 text-[13px] leading-5 text-[#434655]">{task.description}</span>
        {task.notes.length > 0 && (
          <span className="block mt-0.5 text-[13px] leading-5 font-medium text-[#191C1E]">{task.notes.join(', ')}</span>
        )}
      </span>
      <span className="flex items-center justify-between gap-4 w-full @xl:w-auto shrink-0">
        <span className={clsx(MONO, '@xl:text-right')}>
          <span className="block text-sm font-bold text-[#0037B0]">{task.count} {task.unit}</span>
          {task.oldest && (
            <time dateTime={task.oldest.toISOString()} className="block mt-0.5 text-xs text-[#434655]">
              {agoLabel(task.oldest, now)}
            </time>
          )}
        </span>
        <span
          aria-hidden
          className="inline-flex items-center gap-2 rounded-full bg-[#F2F4F6] px-4 py-2 text-sm font-semibold transition-colors group-hover:bg-[#0037B0] group-hover:text-white"
        >
          Kerjakan
          <ArrowRight className="w-4 h-4" />
        </span>
      </span>
    </Link>
  );
}

/** Daftar pekerjaan yang menunggu (Issue #117). Setiap baris membuka tab tempat mengerjakannya. */
export function TaskList({ groups, now }: { groups: TaskGroup[]; now: Date }) {
  if (groups.length === 0) {
    return (
      <div className="rounded-2xl border border-[#E1E2EB] bg-white p-10 text-center text-sm text-[#434655]">
        <CircleCheck aria-hidden className="w-6 h-6 mx-auto mb-2 text-[#006C4A]" />
        Tidak ada pekerjaan yang menunggu.
      </div>
    );
  }
  return groups.map((group, index) => (
    <section key={group.key} aria-labelledby={`task-${group.key}`} className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 id={`task-${group.key}`} className="font-(family-name:--font-task-heading) text-lg font-semibold">{group.title}</h2>
        <span className={clsx(MONO, 'rounded-full bg-[#E0E1F4] px-3 py-0.5 text-xs font-medium text-[#0037B0]')}>
          {group.tasks.length} antrean
        </span>
        {/* Berlaku untuk semua kelompok, jadi cukup disebut sekali. */}
        {index === 0 && <p className="ml-auto text-[13px] text-[#434655]">Yang paling lama menunggu di atas</p>}
      </div>
      <ul className="space-y-3">
        {group.tasks.map((task) => (
          <li key={task.key}><TaskLink task={task} now={now} /></li>
        ))}
      </ul>
    </section>
  ));
}
