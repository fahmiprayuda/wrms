import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { PrintNotifications } from '@/components/layout/print-notifications';
import { SuratJalanSheet } from '@/components/surat-jalan/surat-jalan-sheet';
import { PRINT_POLL_MS, type PendingPrint } from '@/lib/print-notification';

const manifest = (id: string, rejected = 0): PendingPrint => ({
  id,
  manifestNumber: `QC-MNF-${id}`,
  packages: 12,
  rejected,
  handedOverByName: 'Budi',
  receivedByName: 'Sari',
  completedAt: '2026-12-27T07:20:00Z',
});

let data: PendingPrint[];
const fetchMock = vi.fn();
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const poll = () => act(async () => { await vi.advanceTimersByTimeAsync(PRINT_POLL_MS); });

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  data = [];
  fetchMock.mockReset().mockImplementation(async () => ({ ok: true, json: async () => ({ data }) }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('PrintNotifications (Issue #103)', () => {
  it('muncul dan hilang sendiri tanpa refresh', async () => {
    render(<PrintNotifications userId="u1" />);
    await flush();
    expect(screen.queryByText(/belum dicetak/)).toBeNull();

    data = [manifest('1', 2), manifest('2')];
    await poll();
    expect(screen.getByText('2 surat jalan belum dicetak')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('QC-MNF-1 · 12 paket, 2 ditolak'),
      expect.stringMatching(/QC-MNF-2 · 12 paket(?!,)/),
    ]);
    expect(screen.getAllByRole('link')[0]).toHaveAttribute('href', '/surat-jalan/inbound-qc/1');

    data = [];
    await poll();
    expect(screen.queryByText(/belum dicetak/)).toBeNull();
  });

  it('tetap kecil setelah halaman dimuat ulang, dan terbuka lagi untuk surat jalan baru', async () => {
    data = [manifest('1')];
    const { unmount } = render(<PrintNotifications userId="u1" />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Kecilkan' }));
    expect(screen.queryByRole('link')).toBeNull();

    unmount();
    render(<PrintNotifications userId="u1" />);
    await flush();
    expect(screen.queryByRole('link')).toBeNull();

    data = [manifest('1'), manifest('2')];
    await poll();
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('tidak mengambil fokus dari kolom scan', async () => {
    render(<><input aria-label="scan" /><PrintNotifications userId="u1" /></>);
    const input = screen.getByLabelText('scan');
    input.focus();
    data = [manifest('1')];
    await poll();
    expect(input).toHaveFocus();
    for (const target of [screen.getByRole('link'), screen.getByRole('button', { name: 'Kecilkan' })]) {
      const down = createEvent.mouseDown(target);
      fireEvent(target, down);
      expect(down.defaultPrevented).toBe(true);
    }
  });

  it('daftar terakhir tetap tampil saat server gagal menjawab', async () => {
    data = [manifest('1')];
    render(<PrintNotifications userId="u1" />);
    await flush();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await poll();
    expect(screen.getByRole('link')).toBeInTheDocument();
  });
});

describe('SuratJalanSheet mencatat cetak', () => {
  const doc = {
    title: 'INBOUND KE QC', number: 'QC-MNF-1', createdAt: new Date(), from: { role: 'Inbound', name: 'Budi' },
    to: { role: 'Quality Control', name: 'Sari' }, meta: [], columns: [], rows: [], totals: [], notes: null,
  } as React.ComponentProps<typeof SuratJalanSheet>['doc'];

  it('hanya saat dicetak, dan hanya untuk surat jalan yang dicatat', () => {
    const { unmount } = render(<SuratJalanSheet doc={doc} recordPrintId="m1" />);
    expect(fetchMock).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('beforeprint'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ manifestId: 'm1' });

    unmount();
    render(<SuratJalanSheet doc={doc} />);
    window.dispatchEvent(new Event('beforeprint'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
