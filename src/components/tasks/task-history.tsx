import React from 'react';
import Link from 'next/link';
import { Check, ChevronDown, History } from 'lucide-react';
import { clsx } from 'clsx';
import { agoLabel } from '@/lib/age';
import { TASK_HISTORY_DAYS, TASK_HISTORY_LIMIT, wibClock, type TaskHistoryDay, type TaskHistoryEntry } from '@/lib/task-history';

/** Font-nya dimuat di halaman Task. */
const MONO = 'font-(family-name:--font-task-mono)';

function EntrySummary({ entry, isToday, now }: { entry: TaskHistoryEntry; isToday: boolean; now: Date }) {
  const { label, person, manifestNumber, rmaNumbers, finishedAt } = entry;
  return (
    <>
      <span className="grid place-items-center w-8 h-8 shrink-0 rounded-xl bg-[#82F5C1] text-[#003825]">
        <Check aria-hidden className="w-4 h-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-6 font-semibold">{label}</span>
        <span className="block text-[13px] leading-5 text-[#434655] wrap-anywhere">
          {[person, manifestNumber].filter(Boolean).join(' · ')}
        </span>
      </span>
      <span className={clsx(MONO, 'shrink-0 text-right')}>
        {rmaNumbers.length > 0 && <span className="block text-sm font-bold text-[#0037B0]">{rmaNumbers.length} RMA</span>}
        <time dateTime={finishedAt.toISOString()} title={wibClock(finishedAt)} className="block text-xs leading-5 text-[#434655]">
          {isToday ? agoLabel(finishedAt, now) : wibClock(finishedAt)}
        </time>
      </span>
    </>
  );
}

function HistoryEntry(props: { entry: TaskHistoryEntry; isToday: boolean; now: Date }) {
  const { rmaNumbers } = props.entry;
  const row = 'flex items-center gap-3 @xl:gap-4 px-5 @xl:px-6 py-4';
  // Beberapa pekerjaan tidak menunjuk ke RMA, misalnya mencetak surat jalan. Tempat panahnya tetap ada supaya sejajar.
  if (rmaNumbers.length === 0) {
    return <div className={row}><EntrySummary {...props} /><span aria-hidden className="w-4 shrink-0" /></div>;
  }
  return (
    <details className="group">
      <summary
        className={clsx(
          row,
          'cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-[#F8F9FB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0037B0]'
        )}
      >
        <EntrySummary {...props} />
        <ChevronDown aria-hidden className="w-4 h-4 shrink-0 text-[#434655] transition-transform group-open:rotate-180" />
      </summary>
      <ul aria-label="Nomor RMA" className="flex flex-wrap gap-2 px-5 @xl:pl-[72px] @xl:pr-6 pb-4">
        {rmaNumbers.map((rma) => (
          <li key={rma}>
            <Link
              href={`/rma/${encodeURIComponent(rma)}`}
              prefetch={false}
              className={clsx(MONO, 'inline-block rounded-full bg-[#F2F4F6] px-3 py-1 text-xs hover:bg-[#E0E1F4] hover:text-[#0037B0]')}
            >
              {rma}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Pekerjaan yang sudah selesai, per hari (Issue #129). */
export function TaskHistory({ days, now }: { days: TaskHistoryDay[]; now: Date }) {
  if (days.length === 0) {
    return (
      <div className="rounded-2xl border border-[#E1E2EB] bg-white p-10 text-center text-sm text-[#434655]">
        <History aria-hidden className="w-6 h-6 mx-auto mb-2" />
        Belum ada pekerjaan yang selesai dalam {TASK_HISTORY_DAYS} hari terakhir.
      </div>
    );
  }
  const total = days.reduce((n, day) => n + day.entries.length, 0);
  return (
    <>
      {days.map((day) => (
        <section key={day.date} aria-labelledby={`history-${day.date}`} className="space-y-3">
          <h2 id={`history-${day.date}`} className="font-(family-name:--font-task-heading) text-lg font-semibold">{day.title}</h2>
          <ul className="rounded-2xl border border-[#E1E2EB] bg-white divide-y divide-[#E1E2EB] overflow-hidden">
            {day.entries.map((entry) => (
              // Tanpa waktu selesai, supaya baris yang sedang dibuka tidak menutup saat isinya bertambah.
              <li key={[entry.action, entry.personId, entry.manifestNumber].join('|')}>
                <HistoryEntry entry={entry} isToday={day.isToday} now={now} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {total >= TASK_HISTORY_LIMIT && (
        <p className="text-center text-[13px] text-[#434655]">Hanya {TASK_HISTORY_LIMIT} catatan terbaru yang ditampilkan.</p>
      )}
    </>
  );
}
