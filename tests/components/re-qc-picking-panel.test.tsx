import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReQcPickingPanel } from '@/components/reverse-logistic/re-qc-picking-panel';
import type { ReQcTicket } from '@/lib/re-qc-picking';

const refresh = vi.fn();
const router = { refresh };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const ticket = (n: number, over: Partial<ReQcTicket> = {}): ReQcTicket => ({
  ticketId: `t${n}`,
  ticketNumber: `TKT-${n}`,
  type: 'RE_QC',
  status: 'IN_PROGRESS',
  sentToQcAt: null,
  position: { stage: 'STORED', label: `WH-0${n}` },
  rmaNumber: `RMA${n}`,
  origin: null,
  storage: 'Notmatch',
  awbs: [`AWB${n}`],
  sku: `SKU${n}`,
  productName: `Produk ${n}`,
  quantity: 1,
  pcsPerQty: null,
  physicalPcs: null,
  binCode: `WH-0${n}`,
  reason: 'cek fungsi',
  box: null,
  investigationId: null,
  ...over,
});
const tickets = [ticket(1), ticket(2), ticket(3)];

const panel = (list = tickets) => (
  <ReQcPickingPanel tickets={list} awbPackages={[]} officers={[{ id: 'qc1', name: 'Dewi', presence: 'Online' }]} pics={[{ id: 'u1', name: 'Budi' }, { id: 'u2', name: 'Sari' }]} userId="u1" />
);
const scan = (code: string) => {
  const input = screen.getByLabelText('Scan No RMA atau AWB saat mengambil barang');
  fireEvent.change(input, { target: { value: code } });
  fireEvent.submit(input.closest('form')!);
};
const sendButton = (n: number) => screen.getByRole('button', { name: `Serahkan ${n} Barang ke QC` });
const reply = (ok: boolean, body: object) => ({ ok, json: async () => body }) as Response;
const fetchMock = vi.fn();
const lastBody = () => JSON.parse(fetchMock.mock.lastCall![1].body);

beforeEach(() => {
  window.localStorage.clear();
  fetchMock.mockReset();
  refresh.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ReQcPickingPanel (Issue #113)', () => {
  it('hanya menyerahkan barang yang sudah diambil, lalu surat jalannya bisa langsung dicetak', async () => {
    render(panel());
    expect(sendButton(0)).toBeDisabled();
    scan('RMA1');
    fireEvent.click(screen.getByRole('button', { name: 'Barcode rusak RMA2' }));
    const reason = screen.getByLabelText('Alasan tidak bisa di-scan RMA2');
    fireEvent.change(reason, { target: { value: 'label sobek' } });
    fireEvent.submit(reason.closest('form')!);
    expect(sendButton(2)).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Petugas QC penerima/), { target: { value: 'qc1' } });
    expect(screen.getByLabelText('PIC Out')).toHaveValue('u1');
    fireEvent.change(screen.getByLabelText('PIC Out'), { target: { value: 'u2' } });

    fetchMock.mockResolvedValue(reply(true, { message: '2 barang diserahkan.', data: { id: 'm1' } }));
    fireEvent.click(sendButton(2));
    await screen.findByText('2 barang diserahkan.');
    expect(fetchMock.mock.lastCall![0]).toBe('/api/re-qc-handover');
    expect(lastBody()).toEqual({
      receiverId: 'qc1',
      picId: 'u2',
      items: [
        { ticketId: 't1', method: 'SCAN', scannedCode: 'RMA1' },
        { ticketId: 't2', method: 'MANUAL', manualReason: 'label sobek' },
      ],
    });
    expect(screen.getByRole('link', { name: 'Cetak Surat Jalan' })).toHaveAttribute('href', '/surat-jalan/qc-ulang/m1');
    expect(screen.queryByText('RMA1')).toBeNull();
    expect(screen.getByText('RMA3')).toBeInTheDocument();
  });

  it('hasil scan bertahan setelah halaman dimuat ulang', () => {
    const { unmount } = render(panel());
    scan('AWB1');
    unmount();
    render(panel());
    expect(screen.getByText('Isian sebelumnya dipulihkan dan belum disimpan.')).toBeInTheDocument();
    expect(sendButton(1)).toBeInTheDocument();
  });

  it('barang yang tiketnya dibatalkan RL dikeluarkan, dan petugas diminta mengembalikannya ke bin asal', () => {
    const { rerender } = render(panel());
    scan('RMA1');
    scan('RMA2');
    rerender(panel([ticket(1, { status: 'CANCELLED' }), ticket(2)]));
    expect(sendButton(1)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/RMA1 tiket QC Ulangnya dibatalkan RL.*WH-01/);
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('barang yang tidak ada di rak dilaporkan, sisanya tetap bisa diserahkan', async () => {
    render(panel());
    scan('RMA2');
    fireEvent.click(screen.getByRole('button', { name: 'Tidak ditemukan RMA1' }));
    const note = screen.getByLabelText('Catatan barang tidak ditemukan RMA1');
    fireEvent.change(note, { target: { value: 'rak kosong' } });
    fetchMock.mockResolvedValue(reply(true, { message: 'RMA1 masuk Investigasi.' }));
    fireEvent.submit(note.closest('form')!);
    await screen.findByText('RMA1 masuk Investigasi.');
    expect(fetchMock.mock.lastCall![0]).toBe('/api/reverse-logistic/t1/missing');
    expect(lastBody()).toEqual({ notes: 'rak kosong' });
    expect(screen.queryByText('RMA1')).toBeNull();
    expect(sendButton(1)).toBeInTheDocument();
  });

  it('scan barang yang sedang dicari menutup kasusnya dan langsung tercatat diambil', async () => {
    const lost = ticket(1, { position: { stage: 'INVESTIGATION', label: 'Investigasi' }, investigationId: 'c1' });
    render(panel([lost, ticket(2)]));
    fetchMock.mockResolvedValue(reply(true, { message: 'ok' }));
    scan('RMA1');
    await screen.findByText('RMA1 ketemu dan kembali ke daftar ambil.');
    expect(lastBody()).toEqual({ investigationId: 'c1', action: 'FOUND_AT_QC', scannedCode: 'RMA1' });
    expect(sendButton(1)).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it('gagal dari server: pilihan tetap ada dan alasannya tampil', async () => {
    render(panel());
    scan('RMA1');
    fireEvent.change(screen.getByLabelText(/Petugas QC penerima/), { target: { value: 'qc1' } });
    fetchMock.mockResolvedValue(reply(false, { error: 'RMA1: tiket QC Ulangnya dibatalkan RL.' }));
    fireEvent.click(sendButton(1));
    expect(await screen.findByRole('alert')).toHaveTextContent('dibatalkan RL');
    expect(sendButton(1)).toBeEnabled();
    expect(refresh).toHaveBeenCalled();
  });

  it('tidak tampil kalau tidak ada pekerjaan QC Ulang', () => {
    const { container } = render(panel([ticket(1, { type: 'SEND_TO_CUSTOMER' })]));
    expect(container).toBeEmptyDOMElement();
  });
});
