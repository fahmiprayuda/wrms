import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { TaskHistory } from '@/components/tasks/task-history';
import { groupHistoryByDay, TASK_HISTORY_LIMIT, type TaskHistoryEntry } from '@/lib/task-history';

const now = new Date('2026-12-30T08:00:00Z');
const entry = (over: Partial<TaskHistoryEntry> = {}): TaskHistoryEntry => ({
  action: 'HANDOVER_TO_STOCK_CONTROL',
  label: 'Barang diserahkan ke SC',
  personId: 'qc-1',
  person: 'Dewi',
  manifestNumber: 'WHM-1',
  rmaNumbers: ['RMA-1', 'RMA-2'],
  finishedAt: new Date('2026-12-30T05:00:00Z'),
  ...over,
});
const show = (entries: TaskHistoryEntry[]) => render(<TaskHistory days={groupHistoryByDay(entries, now)} now={now} />);

describe('TaskHistory (Issue #129)', () => {
  it('satu serah terima satu baris, dengan nomor RMA yang membuka Detail RMA', () => {
    show([entry()]);
    const today = screen.getByRole('region', { name: 'Hari ini' });
    expect(within(today).getByText('Barang diserahkan ke SC')).toBeInTheDocument();
    expect(today).toHaveTextContent('Dewi · WHM-1');
    expect(today).toHaveTextContent('2 RMA3 jam lalu');
    const rmas = within(today).getByRole('list', { name: 'Nomor RMA', hidden: true });
    expect(within(rmas).getAllByRole('link', { hidden: true }).map((a) => a.getAttribute('href'))).toEqual(['/rma/RMA-1', '/rma/RMA-2']);
  });

  it('baris yang dibuka tetap terbuka saat RMA-nya bertambah', () => {
    const daily = { manifestNumber: null, label: 'Hasil QC diisi' };
    const { container, rerender } = show([entry(daily)]);
    container.querySelector('details')!.open = true;
    const later = entry({ ...daily, rmaNumbers: ['RMA-1', 'RMA-2', 'RMA-3'], finishedAt: new Date('2026-12-30T07:00:00Z') });
    rerender(<TaskHistory days={groupHistoryByDay([later], now)} now={now} />);
    expect(container.querySelector('details')).toHaveTextContent('3 RMA');
    expect(container.querySelector('details')!.open).toBe(true);
  });

  it('hari sebelumnya ditulis jamnya', () => {
    show([entry({ finishedAt: new Date('2026-12-29T07:32:00Z') })]);
    expect(screen.getByRole('region', { name: 'Kemarin' })).toHaveTextContent('14.32 WIB');
  });

  it('pekerjaan yang tidak menunjuk ke RMA tidak menulis "0 RMA" dan tidak bisa dibuka', () => {
    const { container } = show([entry({ label: 'Surat jalan dicetak', rmaNumbers: [] })]);
    expect(container).not.toHaveTextContent('0 RMA');
    expect(container.querySelector('details')).toBeNull();
  });

  it('mengatakan bila kosong atau dipotong', () => {
    const { unmount } = show([]);
    expect(screen.getByText('Belum ada pekerjaan yang selesai dalam 7 hari terakhir.')).toBeInTheDocument();
    unmount();
    show(Array.from({ length: TASK_HISTORY_LIMIT }, (_, i) => entry({ manifestNumber: `WHM-${i}` })));
    expect(screen.getByText(`Hanya ${TASK_HISTORY_LIMIT} catatan terbaru yang ditampilkan.`)).toBeInTheDocument();
  });
});
