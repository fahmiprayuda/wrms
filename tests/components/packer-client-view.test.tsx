import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PackerClientView } from '@/components/packer/packer-client-view';

const router = { refresh: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/components/ui/action-gate', () => ({ useCanPerform: () => true, ActionNotice: () => null }));
vi.mock('@/lib/use-url-tab', async () => {
  const { useState } = await import('react');
  return { useUrlTab: (_: string, __: string[], initial: string) => useState(initial) };
});

type Props = React.ComponentProps<typeof PackerClientView>;
const ticket = { type: 'SEND_TO_SERVICE_CENTER' as const, destinationName: 'Anker Service' };

const item = (rmaNumber: string, over: object = {}) => ({
  id: `id-${rmaNumber}`,
  sku: `SKU-${rmaNumber}`,
  productName: `Produk ${rmaNumber}`,
  quantity: 1,
  pcsPerQty: null,
  physicalPcs: null,
  packingStatus: 'PACKED',
  packerReceivedAt: null,
  packageContent: null,
  arrival: null,
  box: null as { id: string; rmaNumbers: string[] } | null,
  returnOrder: { id: `o-${rmaNumber}`, rmaNumber, trackingNumber: `AWB-${rmaNumber}`, tradeType: 'TD' },
  dispositionActions: [{ actionType: 'RETURN_TO_MERCHANT' }],
  instructions: [],
  ...over,
});
const packed = (rmaNumber: string, packageCode: string, contents: string[], over: object = {}) => ({
  ...item(rmaNumber, over),
  packageCode,
  koli: { weightKg: 2.5, items: contents.map((r) => ({ returnOrder: { rmaNumber: r } })) },
});
const boxA = ['RMA1', 'RMA2', 'RMA3'];
const packedItems = [
  packed('RMA3', 'PKG-AAA', boxA),
  packed('RMA1', 'PKG-AAA', boxA, { productName: 'Nama produk yang sangat panjang '.repeat(6) }),
  packed('RMA2', 'PKG-AAA', boxA),
  packed('RMA9', 'PKG-BBB', ['RMA9'], { dispositionActions: [{ actionType: 'STORED' }], instructions: [ticket] }),
];

const fetchMock = vi.fn();
const view = (over: Partial<Props> = {}) =>
  render(
    <PackerClientView
      initialIncomingManifests={[]}
      currentUserId="u1"
      canConfirmAny={false}
      initialReadyToPack={[]}
      initialPacked={packedItems}
      outboundStaff={[{ id: 'out1', name: 'Rudi', email: '', role: 'OPERATOR' }]}
      {...over}
    />
  );
const openTab = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const cells = (table: HTMLElement) =>
  within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Tabel Packer (Issue #119)', () => {
  it('Siap ke Outbound: urutan RMA, Tujuan, dan Asal tampil tanpa nomor PKG', () => {
    view();
    openTab(/Siap ke Outbound/);
    const [first, second] = screen.getAllByRole('table');
    expect(cells(first).map((c) => [c[1], c[2], c[5], c[6]])).toEqual([
      ['1/3', 'RMA1', 'Kirim ke Merchant', 'Dari QC'],
      ['2/3', 'RMA2', 'Kirim ke Merchant', 'Dari QC'],
      ['3/3', 'RMA3', 'Kirim ke Merchant', 'Dari QC'],
    ]);
    expect(cells(second).map((c) => [c[1], c[2], c[5], c[6]])).toEqual([
      ['1/1', 'RMA9', 'Kirim ke Service Center · Anker Service', 'Dari SC'],
    ]);
    expect(document.body.textContent).not.toContain('PKG');
  });

  it('lebar kolom sama di setiap box, tidak mengikuti isinya', () => {
    view();
    openTab(/Siap ke Outbound/);
    const widths = screen.getAllByRole('table').map((t) => {
      expect(t).toHaveClass('table-fixed');
      return [...t.querySelectorAll('col')].map((c) => c.className);
    });
    expect(widths[0]).toHaveLength(7);
    expect(widths[1]).toEqual(widths[0]);
  });

  it('box yang salah satu isinya cocok dengan pencarian tampil utuh dan urutannya tidak berubah', () => {
    view();
    openTab(/Siap ke Outbound/);
    fireEvent.change(screen.getByPlaceholderText(/Cari RMA/), { target: { value: 'rma2' } });
    const tables = screen.getAllByRole('table');
    expect(tables).toHaveLength(1);
    expect(cells(tables[0]).map((c) => c[1])).toEqual(['1/3', '2/3', '3/3']);
  });

  it('mencentang satu RMA memilih seluruh box', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ message: 'ok', data: { id: 'm1' } }) });
    view();
    openTab(/Siap ke Outbound/);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pilih RMA2' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'out1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Serahkan ke Outbound' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.lastCall![1].body).returnItemIds.sort()).toEqual(['id-RMA1', 'id-RMA2', 'id-RMA3']);
  });

  it('Manifest Masuk: barang SC menampilkan tujuan dari RL, atau belum ada instruksi bila tiketnya dibatalkan', () => {
    const fromSc = { packingStatus: 'PENDING_PACKING', dispositionActions: [{ actionType: 'STORED' }] };
    view({
      initialIncomingManifests: [
        {
          id: 'm1',
          manifestNumber: 'PCK-1',
          receivedByPackerId: 'u1',
          receivedByPackerName: 'Joko',
          createdAt: new Date(),
          returnItems: [item('RMA5', { ...fromSc, instructions: [ticket] }), item('RMA6', fromSc)],
        },
      ],
    });
    expect(cells(screen.getByRole('table')).map((c) => [c[1], c[4], c[5], c[6]])).toEqual([
      ['RMA5', 'Kirim ke Service Center · Anker Service', 'Dari SC', 'Menunggu'],
      ['RMA6', 'Belum ada instruksi', 'Dari SC', 'Menunggu'],
    ]);
    expect(screen.queryByText(/menunggu instruksi RL/i)).not.toBeInTheDocument();
  });

  it('Meja Kerja Packing menampilkan pesan server setelah dikemas', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ message: 'Box RMA7 berhasil dikemas.', data: {} }) });
    view({ initialReadyToPack: [item('RMA7', { packingStatus: 'READY_TO_PACK' })] });
    openTab(/Meja Kerja Packing/);
    expect(cells(screen.getByRole('table'))[0].slice(4)).toEqual(['Kirim ke Merchant', 'Dari QC']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pilih RMA7' }));
    fireEvent.change(screen.getByLabelText('Berat koli (kg)'), { target: { value: '1,5' } });
    fireEvent.click(screen.getByRole('button', { name: /Selesai Dikemas/ }));
    expect(await screen.findByText('Box RMA7 berhasil dikemas.')).toBeInTheDocument();
  });
});

describe('PackerClientView: satu box dari SC (Issue #123)', () => {
  it('centang satu RMA memilih isi box-nya, dan tetap bisa dilepas satu per satu', () => {
    const box = { id: 'b1', rmaNumbers: ['RMA1', 'RMA2'] };
    const ready = (rma: string, over: object = {}) => item(rma, { packingStatus: 'READY_TO_PACK', ...over });
    view({ initialReadyToPack: [ready('RMA1', { box }), ready('RMA2', { box }), ready('RMA3')] });
    openTab(/Meja Kerja Packing/);
    const checks = () => ['RMA1', 'RMA2', 'RMA3'].map((r) => (screen.getByLabelText(`Pilih ${r}`) as HTMLInputElement).checked);
    fireEvent.click(screen.getByLabelText('Pilih RMA2'));
    expect(checks()).toEqual([true, true, false]);
    fireEvent.click(screen.getByLabelText('Pilih RMA1'));
    expect(checks()).toEqual([false, true, false]);
  });
});
