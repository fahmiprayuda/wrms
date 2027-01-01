import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RequestReQcButton } from '@/components/inspection/request-re-qc-button';
import type { ReQcTarget } from '@/lib/re-qc-request';

const fetchMock = vi.fn();
const onRequested = vi.fn();
beforeEach(() => {
  // jsdom belum punya showModal.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  fetchMock.mockReset();
  onRequested.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const target = (over: Partial<ReQcTarget> = {}): ReQcTarget => ({
  returnItemId: 'i1', place: 'Keep Log (rak LOG-01-01-01)', arrival: 'Main', quantity: 2, problem: null, ticketNumber: null, boxmates: [], ...over,
});
const show = (...targets: ReQcTarget[]) =>
  render(
    <RequestReQcButton
      targets={targets.length > 0 ? targets : [target()]}
      reasonFor={(t) => `Satukan dengan barang di ${t.place}.`}
      shipmentId="s2"
      rmaNumber="RMA-1"
      onRequested={onRequested}
    />
  );
const openButton = () => screen.getByRole('button', { name: 'Minta QC Ulang' });
const body = () => JSON.parse(fetchMock.mock.lastCall![1].body);

describe('RequestReQcButton (Issue #135, #139)', () => {
  it('nonaktif dengan alasannya bila barangnya belum bisa diminta', () => {
    show(target({ problem: 'Barang ini punya tiket TKT-9 (Kirim ke Merchant). Minta RL membatalkannya dulu.' }));
    expect(openButton()).toBeDisabled();
    expect(screen.getByText(/TKT-9/)).toBeInTheDocument();
  });

  it('alasan sudah terisi dan bisa diubah, lalu dikirim ke SC bersama barang yang diminta', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ message: 'ok' }) });
    show();
    fireEvent.click(openButton());
    expect(screen.getByText('Main · Keep Log (rak LOG-01-01-01) · 2 qty')).toBeInTheDocument();
    const reason = screen.getByLabelText(/Alasan/);
    expect(reason).toHaveValue('Satukan dengan barang di Keep Log (rak LOG-01-01-01).');
    fireEvent.change(reason, { target: { value: 'Cek kelengkapan bersama' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kirim ke SC' }));
    await waitFor(() => expect(onRequested).toHaveBeenCalledOnce());
    expect(fetchMock.mock.lastCall![0]).toBe('/api/inspection/request-re-qc');
    expect(body()).toEqual({ shipmentId: 's2', returnItemId: 'i1', reason: 'Cek kelengkapan bersama' });
  });

  it('RMA dengan beberapa stok: petugas memilih barangnya, dan alasannya mengikuti pilihan', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ message: 'ok' }) });
    show(
      target({ problem: 'Barang belum di rak.' }),
      target({ returnItemId: 'i2', place: 'Keep WH (rak KWH-1)', arrival: 'Follow-up #2', quantity: 1 }),
      target({ returnItemId: 'i3', place: 'BKP (rak BKP-1)', arrival: 'Follow-up #3', quantity: 1, ticketNumber: 'TKT-5' })
    );
    fireEvent.click(openButton());
    expect(screen.getByRole('radio', { name: /^Main/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /^Follow-up #2/ })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /^Follow-up #3/ }));
    expect(screen.getByLabelText(/Alasan/)).toHaveValue('Satukan dengan barang di BKP (rak BKP-1).');
    expect(screen.getByText('TKT-5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Kirim ke SC' }));
    await waitFor(() => expect(onRequested).toHaveBeenCalledOnce());
    expect(body().returnItemId).toBe('i3');
  });

  it('menyebut RMA satu box yang ikut diambil, dan menampilkan penolakan server', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Sudah ada tiket QC Ulang TKT-1.' }) });
    show(target({ boxmates: ['RMA-2', 'RMA-3'] }));
    fireEvent.click(openButton());
    expect(screen.getByText('RMA-2, RMA-3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Kirim ke SC' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sudah ada tiket QC Ulang TKT-1.');
    expect(onRequested).not.toHaveBeenCalled();
  });
});
