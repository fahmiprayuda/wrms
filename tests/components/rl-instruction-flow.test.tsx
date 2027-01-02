import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InstructionPreview } from '@/components/reverse-logistic/instruction-preview';
import { CreatedNotice, InstructionSelectionProvider } from '@/components/reverse-logistic/instruction-selection';
import { StockPicker } from '@/components/reverse-logistic/stock-picker';
import type { StockPage } from '@/services/rl-instruction-service';

const router = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next/form', () => ({
  default: ({ children }: { children: React.ReactNode }) => <form>{children}</form>,
}));

type Row = StockPage['rows'][number];
const box = { id: 'b1', rmaNumbers: ['RMA2', 'RMA3'] };
const item = (n: number, over: Partial<Row> = {}): Row => ({
  returnItemId: `i${n}`, rmaNumber: `RMA${n}`, origin: null, storage: 'Keep Log', trackingNumber: `AWB${n}`, sku: `SKU${n}`, productName: 'Kaos',
  quantity: 1, pcsPerQty: null, physicalPcs: null, location: 'LOG-01', receivedAt: null, activeTicket: '', ineligibleReason: null,
  reQcIneligibleReason: null, box: null, boxWaiting: [], rejectReason: null, ...over,
});
const boxed = { box, boxWaiting: ['RMA2', 'RMA3'] };
const stock = (rows: Row[]): StockPage => ({ rows, counts: { ALL: rows.length, KEEP_LOG: rows.length, URGENT: 0 }, total: rows.length, page: 1, pageCount: 1 });

/** Kedua langkah dalam satu provider, seperti di layout halaman aslinya. */
const open = (rows: Row[], canManage = true) =>
  render(
    <InstructionSelectionProvider>
      <StockPicker stock={stock(rows)} query="" view="ALL" canManage={canManage} />
      <InstructionPreview bins={['LOG-02']} />
      <CreatedNotice />
    </InstructionSelectionProvider>
  );
const pick = (n: number) => fireEvent.click(screen.getByLabelText(`Pilih RMA${n} SKU${n}`));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submitButton = (n: number) => screen.getByRole('button', { name: `Submit ${n} instruksi` });
const fetchMock = vi.fn();

beforeEach(() => {
  router.replace.mockReset();
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ message: '2 tiket instruksi dibuat.' }) });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('pilih barang, preview, lalu submit (Issue #141)', () => {
  it('satu instruksi untuk semua pilihan, dengan AWB masing-masing, lalu membuka Daftar Tiket', async () => {
    open([item(1), item(4)]);
    expect(screen.getByText('Belum ada barang yang dipilih.')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Pilih semua yang tampil'));
    expect(screen.getByRole('link', { name: 'Lanjut ke Preview' })).toHaveAttribute('href', '/reverse-logistic/preview');

    fill('Tujuan', 'Toko A');
    fill('Tanggal pickup', '2099-01-05');
    fill('AWB keluar RMA1 SKU1', 'RMA1-050199');
    expect(screen.getByLabelText('Ringkasan instruksi')).toHaveTextContent('2 barang (2 RMA) · Kirim ke Merchant · Toko A · pickup 5 Jan 2099');
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(submitButton(2));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/reverse-logistic?tab=tickets'));
    const { instructions } = JSON.parse(fetchMock.mock.lastCall![1].body);
    expect(instructions.map((i: { returnItemId: string; outboundAwb: string }) => [i.returnItemId, i.outboundAwb])).toEqual([['i1', 'RMA1-050199'], ['i4', '']]);
    expect(await screen.findByRole('status')).toHaveTextContent('2 tiket instruksi dibuat.');
    expect(screen.queryByText('2 barang dipilih')).toBeNull();
  });

  it('kalau ditolak server, pilihan dan isiannya tetap ada', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'RMA1 / SKU1: Sudah punya tiket instruksi aktif.' }) });
    open([item(1)]);
    pick(1);
    fill('Tujuan', 'Toko A');
    fill('Tanggal pickup', '2099-01-05');
    fireEvent.click(submitButton(1));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sudah punya tiket');
    expect(screen.getByLabelText('Tujuan')).toHaveValue('Toko A');
    expect(submitButton(1)).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('AWB yang sama untuk dua RMA menahan submit', () => {
    open([item(1), item(4)]);
    fireEvent.click(screen.getByLabelText('Pilih semua yang tampil'));
    fill('AWB keluar RMA1 SKU1', 'X1');
    fill('AWB keluar RMA4 SKU4', 'x1');
    expect(screen.getByRole('alert')).toHaveTextContent('Satu AWB hanya untuk satu RMA');
    expect(submitButton(2)).toBeDisabled();
  });

  it('isi box ikut tercentang dan ikut dikeluarkan', () => {
    open([item(1), item(2, boxed), item(3, boxed)]);
    pick(1);
    pick(2);
    expect(screen.getByLabelText('Pilih RMA3 SKU3')).toBeChecked();
    expect(submitButton(3)).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Keluarkan RMA3 SKU3' }));
    expect(submitButton(1)).toBeEnabled();
  });

  it('isi box yang tidak bisa dipilih menahan submit dan diarahkan ke QC Ulang (Issue #123)', () => {
    open([item(2, boxed), item(3, { ...boxed, ineligibleReason: 'Barang sedang diinvestigasi atau dinyatakan hilang.' })]);
    pick(2);
    expect(screen.getByRole('alert')).toHaveTextContent('RMA2 satu box dengan RMA3');
    expect(screen.getByRole('alert')).toHaveTextContent('pilih QC Ulang untuk semuanya');
    expect(submitButton(1)).toBeDisabled();
  });

  it('barang yang tidak bisa QC Ulang dikeluarkan sekaligus', () => {
    open([item(1), item(4, { reQcIneligibleReason: 'QC Ulang hanya untuk barang yang tersimpan di rak.' })]);
    fireEvent.click(screen.getByLabelText('Pilih semua yang tampil'));
    fill('Jenis instruksi', 'RE_QC');
    expect(submitButton(2)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Keluarkan 1 barang ini dari daftar' }));
    expect(submitButton(1)).toBeEnabled();
  });

  it('peran yang hanya melihat tidak mendapat kotak centang', () => {
    open([item(1)], false);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
