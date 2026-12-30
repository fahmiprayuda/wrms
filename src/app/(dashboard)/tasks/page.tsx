import React from 'react';
import { Geist, JetBrains_Mono, Outfit } from 'next/font/google';
import { clsx } from 'clsx';
import { auth } from '@/lib/auth';
import { summarizeTasks, TASK_POLL_MS } from '@/lib/tasks';
import { TaskService } from '@/services/task-service';
import { TaskList, TaskSummaryCards } from '@/components/tasks/task-list';
import { AutoRefresh } from '@/components/ui/auto-refresh';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Task — WRMS',
  description: 'Pekerjaan yang sedang menunggu peran Anda',
};

export const dynamic = 'force-dynamic';

const geist = Geist({ subsets: ['latin'] });
const heading = Outfit({ subsets: ['latin'], variable: '--font-task-heading' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-task-mono' });

async function TasksPage() {
  const role = (await auth())?.user?.role;
  const [groups, finishedToday] = await Promise.all([TaskService.getGroups(role), TaskService.countFinishedToday(role)]);
  const now = new Date();

  return (
    <div className={clsx(geist.className, heading.variable, mono.variable, '@container max-w-5xl mx-auto py-2 space-y-8 text-[#191C1E]')}>
      <AutoRefresh everyMs={TASK_POLL_MS} renderedAt={now.toISOString()} />
      <div className="max-w-xl">
        <h1 className="font-(family-name:--font-task-heading) text-4xl font-bold tracking-tight">Task</h1>
        <p className="mt-2 text-sm leading-5 text-[#434655]">
          Pekerjaan yang sedang menunggu. Klik barisnya untuk mengerjakan; baris hilang sendiri setelah selesai.
        </p>
      </div>
      <TaskSummaryCards summary={summarizeTasks(groups)} finishedToday={finishedToday} now={now} />
      <TaskList groups={groups} now={now} />
    </div>
  );
}

export default withPageAccess('/tasks', TasksPage);
