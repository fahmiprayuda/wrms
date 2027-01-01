import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RequestReQcButton } from '@/components/inspection/request-re-qc-button';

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

const show = (option: { problem?: string | null; boxmates?: string[] } = {}) =>
  render(
    <RequestReQcButton problem={null} boxmates={[]} {...option} shipmentId="s2" rmaNumber="RMA-1" trackingNumber="JNE-2" onRequested={onRequested} />
  );
const openButton = () => screen.getByRole('button', { name: 'Minta QC Ulang' });

describe('RequestReQcButton (Issue #135)', () => {
  it('nonaktif dengan alasannya bila barang pertama belum bisa diminta', () => {
    show({ problem: 'Barang pertama punya tiket TKT-9 (Kirim ke Merchant). Minta RL membatalkannya dulu.' });
    expect(openButton()).toBeDisabled();
    expect(screen.getByText(/TKT-9/)).toBeInTheDocument();
  });

  it('alasan sudah terisi dan bisa diubah, lalu dikirim ke SC', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ message: 'ok' }) });
    show();
    fireEvent.click(openButton());
    const reason = screen.getByLabelText(/Alasan/);
    expect((reason as HTMLTextAreaElement).value).toContain('JNE-2');
    fireEvent.change(reason, { target: { value: 'Cek kelengkapan bersama' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kirim ke SC' }));
    await waitFor(() => expect(onRequested).toHaveBeenCalledOnce());
    expect(fetchMock.mock.lastCall![0]).toBe('/api/inspection/request-re-qc');
    expect(JSON.parse(fetchMock.mock.lastCall![1].body)).toEqual({ shipmentId: 's2', reason: 'Cek kelengkapan bersama' });
  });

  it('menyebut RMA satu box yang ikut diambil, dan menampilkan penolakan server', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Sudah ada tiket QC Ulang TKT-1.' }) });
    show({ boxmates: ['RMA-2', 'RMA-3'] });
    fireEvent.click(openButton());
    expect(screen.getByText('RMA-2, RMA-3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Kirim ke SC' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sudah ada tiket QC Ulang TKT-1.');
    expect(onRequested).not.toHaveBeenCalled();
  });
});
