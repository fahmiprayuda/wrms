import React from 'react';
import { auth } from '@/lib/auth';
import { TASK_POLL_MS } from '@/lib/tasks';
import { TaskService } from '@/services/task-service';
import { TaskList } from '@/components/tasks/task-list';
import { AutoRefresh } from '@/components/ui/auto-refresh';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Task — WRMS',
  description: 'Pekerjaan yang sedang menunggu peran Anda',
};

export const dynamic = 'force-dynamic';

async function TasksPage() {
  const session = await auth();
  const groups = await TaskService.getGroups(session?.user?.role);
  const now = new Date();

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <AutoRefresh everyMs={TASK_POLL_MS} renderedAt={now.toISOString()} />
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Task</h1>
        <p className="mt-1 text-xs text-slate-600">
          Pekerjaan yang sedang menunggu. Klik barisnya untuk mengerjakan; baris hilang sendiri setelah selesai.
        </p>
      </div>
      <TaskList groups={groups} now={now} />
    </div>
  );
}

export default withPageAccess('/tasks', TasksPage);
