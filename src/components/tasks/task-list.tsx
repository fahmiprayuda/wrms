import React from 'react';
import Link from 'next/link';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { ageLabel } from '@/lib/age';
import type { TaskGroup, TaskRow } from '@/lib/tasks';

function TaskLink({ task, now }: { task: TaskRow; now: Date }) {
  return (
    <Link
      href={task.href}
      className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A66C2]"
    >
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-slate-900">{task.label}</span>
        {task.notes.length > 0 && <span className="block mt-0.5 text-xs text-slate-600">{task.notes.join(', ')}</span>}
      </span>
      <span className="flex items-center gap-3 shrink-0">
        <span className="text-right">
          <span className="block text-sm font-bold text-[#0A66C2]">{task.count} {task.unit}</span>
          {task.oldest && <span className="block mt-0.5 text-xs text-slate-600">paling lama {ageLabel(task.oldest, now)}</span>}
        </span>
        <ChevronRight aria-hidden className="w-4 h-4 text-slate-400" />
      </span>
    </Link>
  );
}

/** Daftar pekerjaan yang menunggu (Issue #117). Setiap baris membuka tab tempat mengerjakannya. */
export function TaskList({ groups, now }: { groups: TaskGroup[]; now: Date }) {
  if (groups.length === 0) {
    return (
      <div className="rounded-lg bg-white border border-slate-200 p-10 text-center text-sm text-slate-600">
        <CheckCircle2 aria-hidden className="w-6 h-6 mx-auto mb-2 text-emerald-600" />
        Tidak ada pekerjaan yang menunggu.
      </div>
    );
  }
  return groups.map((group) => (
    <section key={group.key} aria-labelledby={`task-${group.key}`} className="space-y-2">
      <h2 id={`task-${group.key}`} className="text-sm font-bold text-slate-900">{group.title}</h2>
      <ul className="rounded-lg bg-white border border-slate-200 divide-y divide-slate-100 overflow-hidden">
        {group.tasks.map((task) => (
          <li key={task.key}><TaskLink task={task} now={now} /></li>
        ))}
      </ul>
    </section>
  ));
}
