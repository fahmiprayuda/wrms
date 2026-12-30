import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import { Sidebar } from '@/components/layout/sidebar';
import { TaskList, TaskSummaryCards } from '@/components/tasks/task-list';
import { AutoRefresh } from '@/components/ui/auto-refresh';
import { buildTaskGroups, TASK_POLL_MS } from '@/lib/tasks';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const nav = vi.hoisted(() => ({ pathname: '/tasks' }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => nav.pathname }));

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const poll = () => act(async () => { await vi.advanceTimersByTimeAsync(TASK_POLL_MS); });

describe('TaskList (Issue #117)', () => {
  const now = new Date('2026-12-28T03:00:00Z');
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

  it('seluruh baris adalah tautan ke tab yang dituju', () => {
    const groups = buildTaskGroups('QC_INSPECTOR', {
      QC_QUEUE: { since: [daysAgo(1), daysAgo(2)] },
      QC_TO_SC: { since: [null] },
    });
    render(<TaskList groups={groups} now={now} />);

    const [queue, toSc] = screen.getAllByRole('link');
    expect(queue).toHaveAttribute('href', '/inspection?tab=PENDING');
    expect(queue).toHaveTextContent(/Pending QC Queue.*Periksa kondisi fisik.*2 paket.*2 hari lalu/);
    // Tanpa waktu tunggu yang tercatat, umurnya tidak ditulis.
    expect(toSc).toHaveTextContent(/Serahkan ke SC.*1 RMA/);
    expect(toSc).not.toHaveTextContent(/lalu|baru saja/);
  });

  it('area dan rinciannya terbaca', () => {
    render(
      <TaskList
        now={now}
        groups={buildTaskGroups('OPERATOR', { INBOUND_HANDOVER: { since: [daysAgo(3)], notes: ['1 ditolak QC dan perlu dicari'] } })}
      />
    );
    const inbound = screen.getByRole('region', { name: 'Inbound' });
    expect(within(inbound).getByRole('link')).toHaveTextContent('1 ditolak QC dan perlu dicari');
  });

  it('mengatakan bila tidak ada pekerjaan', () => {
    render(<TaskList groups={[]} now={now} />);
    expect(screen.getByText('Tidak ada pekerjaan yang menunggu.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('TaskSummaryCards (Issue #127)', () => {
  const now = new Date('2026-12-28T03:00:00Z');

  it('menyebut pekerjaan yang paling lama menunggu', () => {
    const oldest = { label: 'Pending QC Queue', since: new Date(now.getTime() - 3 * 3_600_000) };
    const { container } = render(<TaskSummaryCards summary={{ total: 2, oldest }} finishedToday={14} now={now} />);
    expect(container).toHaveTextContent('Total Antrean2tugas menunggu');
    expect(container).toHaveTextContent('Menunggu Terlama3 jam laluPending QC Queue');
    expect(container).toHaveTextContent('Selesai Hari Ini14pekerjaan');
  });

  it('tetap terbaca saat tidak ada antrean', () => {
    const { container, rerender } = render(<TaskSummaryCards summary={{ total: 0, oldest: null }} finishedToday={0} now={now} />);
    expect(container).toHaveTextContent('Menunggu Terlama-tidak ada antrean');
    rerender(<TaskSummaryCards summary={{ total: 1, oldest: null }} finishedToday={0} now={now} />);
    expect(container).toHaveTextContent('Menunggu Terlama-waktunya tidak tercatat');
  });
});

describe('angka di menu Task', () => {
  let count: number;
  let ok: boolean;
  const fetchMock = vi.fn();
  const menu = () => screen.getByRole('link', { name: /^Task/ });

  beforeEach(() => {
    vi.useFakeTimers();
    nav.pathname = '/tasks';
    count = 0;
    ok = true;
    fetchMock.mockReset().mockImplementation(async (url: string) => ({
      ok,
      json: async () => ({ data: url === '/api/tasks' ? { count } : [] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('ada tepat di bawah Dashboard dan diperbarui sendiri', async () => {
    render(<Sidebar userRole="REVERSE_LOGISTIC" />);
    await flush();
    expect(menu()).toHaveTextContent(/^Task$/);
    const links = within(screen.getByRole('navigation')).getAllByRole('link');
    expect(links.slice(0, 2).map((l) => l.getAttribute('href'))).toEqual(['/dashboard', '/tasks']);

    count = 3;
    await poll();
    expect(menu()).toHaveTextContent(/^Task3$/);
  });

  it('dihitung ulang setelah pindah halaman', async () => {
    const { rerender } = render(<Sidebar userRole="OPERATOR" />);
    await flush();
    count = 2;
    nav.pathname = '/putaway';
    rerender(<Sidebar userRole="OPERATOR" />);
    await flush();
    expect(menu()).toHaveTextContent(/^Task2$/);
  });

  it('angka terakhir tetap tampil saat server gagal menjawab', async () => {
    count = 4;
    render(<Sidebar userRole="OPERATOR" />);
    await flush();
    ok = false;
    await poll();
    expect(menu()).toHaveTextContent(/^Task4$/);
  });
});

describe('AutoRefresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    router.refresh.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('memuat ulang sesuai jedanya', async () => {
    render(<AutoRefresh everyMs={TASK_POLL_MS} />);
    expect(router.refresh).not.toHaveBeenCalled();
    await poll();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('isi lama yang dibuka lagi lewat tombol back langsung dimuat ulang', () => {
    const first = render(<AutoRefresh renderedAt="2026-12-28T03:00:00Z" />);
    expect(router.refresh).not.toHaveBeenCalled();
    first.unmount();

    const back = render(<AutoRefresh renderedAt="2026-12-28T03:00:00Z" />);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // Jawaban server yang baru tidak memicu muat ulang lagi.
    back.rerender(<AutoRefresh renderedAt="2026-12-28T03:05:00Z" />);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
