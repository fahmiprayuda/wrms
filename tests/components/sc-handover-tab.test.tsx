import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RoleProvider } from '@/components/ui/action-gate';
import { ScHandoverTab } from '@/components/warehouse-handover/sc-handover-tab';
import type { ReadyScOrder } from '@/types/views';

const entry = (n: number, over: Partial<ReadyScOrder> = {}): ReadyScOrder => ({
  orderId: `o${n}`,
  returnItemId: `i${n}`,
  origin: null,
  rmaNumber: `RMA100${n}`,
  awbs: [`AWB${n}`],
  isReQc: n === 3,
  weightKg: null,
  quantity: 1,
  physicalPcs: null,
  items: [{ id: `i${n}`, sku: `SKU${n}`, productName: `Produk ${n}`, quantity: 1, pcsPerQty: null, physicalPcs: null, storage: 'Notmatch', notes: '' }],
  arrivalCount: 1,
  inspectedAt: new Date('2026-12-27T03:00:00Z'),
  inspectorName: 'QC',
  boxId: null,
  arrivalBoxId: null,
  ...over,
});
const entries = [entry(1), entry(2), entry(3)];

const open = (role = 'QC_INSPECTOR', rows = entries) =>
  render(
    <RoleProvider role={role}>
      <ScHandoverTab entries={rows} receivers={[{ id: 'u1', name: 'Budi' }]} onDone={() => {}} />
    </RoleProvider>
  );
const weight = (n: number) => screen.getByLabelText(`Berat RMA100${n} (kg)`) as HTMLInputElement;
const tick = (n: number) => screen.getByLabelText(`Serahkan RMA100${n}`) as HTMLInputElement;
const all = () => screen.getByLabelText('Pilih semua yang tampil');
const type = (n: number, value: string) => fireEvent.change(weight(n), { target: { value } });
const filter = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => window.localStorage.clear());

describe('ScHandoverTab (Issue #99)', () => {
  it('uncheck semua tidak menghapus berat, juga setelah halaman dibuka ulang', () => {
    const { unmount } = open();
    type(1, '1,5');
    type(2, '2');
    fireEvent.click(all());
    fireEvent.click(all());
    expect([tick(1).checked, tick(2).checked, tick(3).checked]).toEqual([false, false, false]);
    expect([weight(1).value, weight(2).value]).toEqual(['1,5', '2']);

    unmount();
    open();
    expect(tick(1).checked).toBe(false);
    expect(weight(1).value).toBe('1,5');
    fireEvent.click(tick(1));
    expect(weight(1).value).toBe('1,5');
  });

  it('checkbox kepala tabel tidak mengubah barang yang tidak tampil', () => {
    open();
    fireEvent.click(tick(1));
    fireEvent.change(screen.getByLabelText('Cari di daftar'), { target: { value: 'RMA1002' } });
    fireEvent.click(all());
    fireEvent.click(all());
    fireEvent.change(screen.getByLabelText('Cari di daftar'), { target: { value: '' } });
    expect([tick(1).checked, tick(2).checked]).toEqual([true, false]);
  });

  it('indikator dan filter mengikuti centang dan berat, dan baris yang diketik tidak hilang', () => {
    open();
    type(1, '1');
    fireEvent.click(tick(2));
    expect(screen.getByText('2/3')).toBeDefined();
    expect(screen.getByText('1/2')).toBeDefined();

    filter(/Belum ditimbang \(1\)/);
    expect(screen.queryByLabelText('Serahkan RMA1001')).toBeNull();
    fireEvent.focus(weight(2));
    type(2, '1');
    type(2, '12');
    expect(weight(2).value).toBe('12');
    fireEvent.keyDown(weight(2), { key: 'Enter' });
    expect(screen.getByText('Semua barang yang dicentang sudah ditimbang.')).toBeDefined();
  });

  it('hanya barang QC ulang yang bertanda', () => {
    open();
    expect(screen.getAllByText('QC Ulang')).toHaveLength(1);
    expect(tick(3).closest('tr')!.textContent).toContain('QC Ulang');
  });

  it('scan menemukan barang yang tersembunyi oleh filter', () => {
    open();
    type(1, '1');
    fireEvent.click(tick(2));
    filter(/Belum ditimbang/);
    const scan = screen.getByLabelText('Scan No RMA / AWB');
    fireEvent.change(scan, { target: { value: 'awb1' } });
    fireEvent.submit(scan.closest('form')!);
    expect(document.activeElement).toBe(weight(1));
    expect(weight(1).value).toBe('1');
  });

  it('hanya mengirim yang dicentang, dan berat yang tersisa tetap ada', async () => {
    const fetchMock = vi.fn(async (...args: [string, RequestInit]) => {
      void args;
      return { ok: true, json: async () => ({ message: 'ok' }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    open();
    type(1, '1,5');
    type(2, '9999');
    fireEvent.click(tick(2));
    fireEvent.change(screen.getByLabelText('Penerima Stock Control'), { target: { value: 'u1' } });
    fireEvent.click(screen.getByRole('button', { name: /Serahkan \(1 barang.*1[.,]5/ }));
    await waitFor(() => expect(screen.queryByLabelText('Serahkan RMA1001')).toBeNull());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).items).toEqual([{ returnItemId: 'i1', weightKg: 1.5 }]);
    expect(weight(2).value).toBe('9999');
    vi.unstubAllGlobals();
  });

  it('selain QC hanya bisa melihat dan mencari', () => {
    open('OPERATOR');
    expect(screen.getByRole('note')).toHaveTextContent('Hanya QC atau Warehouse Lead yang bisa menyerahkan barang ke Stock Control.');
    for (const el of [tick(1), weight(1), all(), screen.getByLabelText('Penerima Stock Control'), screen.getByLabelText(/Scan No RMA/)]) {
      expect(el).toBeDisabled();
    }
    expect(screen.getByLabelText('Cari di daftar')).toBeEnabled();
  });
});

describe('ScHandoverTab: satu box (Issue #123)', () => {
  const arrived = [entry(1, { arrivalBoxId: 'box' }), entry(2, { arrivalBoxId: 'box' }), entry(3)];
  const setBox = (n: number, option: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Ubah box RMA100${n}` }));
    const select = screen.getByLabelText(`Box RMA100${n}`) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: [...select.options].find((o) => o.text === option)!.value } });
  };
  async function submitted() {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ message: 'Manifest dibuat.' }) });
    vi.stubGlobal('fetch', fetchMock);
    fireEvent.change(screen.getByLabelText('Penerima Stock Control'), { target: { value: 'u1' } });
    fireEvent.click(screen.getByRole('button', { name: /^Serahkan \(/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ya, Serahkan' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    vi.unstubAllGlobals();
    return JSON.parse(fetchMock.mock.lastCall![1].body).boxes;
  }

  it('RMA yang datang satu box dan diserahkan bersama otomatis bertanda', async () => {
    open('QC_INSPECTOR', arrived);
    fireEvent.click(tick(1));
    expect(screen.queryByText(/^Box /)).toBeNull();
    fireEvent.click(tick(2));
    expect(screen.getByText('Box 1/2')).toBeInTheDocument();
    expect(await submitted()).toEqual([['i1', 'i2']]);
  });

  it('QC bisa memisahkan dan menggabungkan', async () => {
    open('QC_INSPECTOR', arrived);
    fireEvent.click(all());
    setBox(1, 'Box sendiri');
    expect(screen.queryByText(/^Box /)).toBeNull();
    setBox(3, 'Satu box dengan RMA1002');
    expect(await submitted()).toEqual([['i2', 'i3']]);
  });
});

describe('ScHandoverTab: dua barang dari RMA yang sama (Issue #139)', () => {
  const origin = 'Follow-up #2 · Kelengkapan';
  const two = [entry(1), entry(2, { rmaNumber: 'RMA1001', origin })];
  const scan = (code: string) => {
    const input = screen.getByLabelText('Scan No RMA / AWB');
    fireEvent.change(input, { target: { value: code } });
    fireEvent.submit(input.closest('form')!);
  };
  const extra = () => screen.getByLabelText(`Serahkan RMA1001 ${origin}`) as HTMLInputElement;

  it('scan No RMA meminta petugas memilih, AWB paketnya langsung memilih', () => {
    open('QC_INSPECTOR', two);
    scan('RMA1001');
    expect([tick(1).checked, extra().checked]).toEqual([false, false]);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(origin) }));
    expect([tick(1).checked, extra().checked]).toEqual([false, true]);
    scan('AWB1');
    expect([tick(1).checked, extra().checked]).toEqual([true, true]);
  });
});
