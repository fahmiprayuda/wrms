import React from 'react';
import Link from 'next/link';
import { Geist, JetBrains_Mono, Outfit } from 'next/font/google';
import { clsx } from 'clsx';
import { auth } from '@/lib/auth';
import { groupHistoryByDay, TASK_HISTORY_DAYS } from '@/lib/task-history';
import { summarizeTasks, TASK_POLL_MS } from '@/lib/tasks';
import { TaskHistoryService } from '@/services/task-history-service';
import { TaskService } from '@/services/task-service';
import { TaskHistory } from '@/components/tasks/task-history';
import { TaskList, TaskSummaryCards } from '@/components/tasks/task-list';
import { AutoRefresh } from '@/components/ui/auto-refresh';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Task — WRMS',
  description: 'Pekerjaan yang menunggu dan yang sudah selesai untuk peran Anda',
};

export const dynamic = 'force-dynamic';

const geist = Geist({ subsets: ['latin'] });
const heading = Outfit({ subsets: ['latin'], variable: '--font-task-heading' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-task-mono' });

const TABS = [
  { href: '/tasks', label: 'Menunggu', isHistory: false },
  { href: '/tasks?tab=history', label: 'Riwayat', isHistory: true },
];

async function WaitingTasks({ role }: { role: string | undefined }) {
  const groups = await TaskService.getGroups(role);
  const now = new Date();
  return (
    <>
      <TaskSummaryCards summary={summarizeTasks(groups)} now={now} />
      <TaskList groups={groups} now={now} />
    </>
  );
}

async function FinishedTasks({ role }: { role: string | undefined }) {
  const now = new Date();
  return <TaskHistory days={groupHistoryByDay(await TaskHistoryService.getRecent(role, now), now)} now={now} />;
}

async function TasksPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const [session, { tab }] = await Promise.all([auth(), searchParams]);
  const role = session?.user?.role;
  const isHistory = tab === 'history';

  return (
    <div className={clsx(geist.className, heading.variable, mono.variable, '@container max-w-5xl mx-auto py-2 space-y-8 text-[#191C1E]')}>
      <AutoRefresh everyMs={TASK_POLL_MS} renderedAt={new Date().toISOString()} />
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="max-w-xl">
          <h1 className="font-(family-name:--font-task-heading) text-4xl font-bold tracking-tight">Task</h1>
          <p className="mt-2 text-sm leading-5 text-[#434655]">
            {isHistory
              ? `Pekerjaan yang selesai dalam ${TASK_HISTORY_DAYS} hari terakhir. Klik barisnya untuk melihat nomor RMA.`
              : 'Pekerjaan yang sedang menunggu. Klik barisnya untuk mengerjakan; baris hilang sendiri setelah selesai.'}
          </p>
        </div>
        <nav aria-label="Tab Task" className="flex gap-1 rounded-full bg-[#E0E1F4] p-1">
          {TABS.map(({ href, label, isHistory: target }) => (
            <Link
              key={href}
              href={href}
              aria-current={target === isHistory ? 'page' : undefined}
              className={clsx(
                'rounded-full px-4 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0037B0]',
                target === isHistory ? 'bg-white text-[#0037B0]' : 'text-[#434655] hover:text-[#0037B0]'
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
      {isHistory ? <FinishedTasks role={role} /> : <WaitingTasks role={role} />}
    </div>
  );
}

export default withPageAccess('/tasks', TasksPage);
