import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { StorageRecap } from '@/components/storage/storage-recap';
import { parseStayFilter } from '@/lib/stock-control';
import type { Recap } from '@/services/stock-control-service';

const row = (id: string, over: Partial<Recap['rows'][number]> = {}): Recap['rows'][number] => ({
  id, rmaNumber: 'RMA1', orderItemId: '123-456', sku: 'SKU1', productName: 'Kaos kaki', quantity: 1, pcsPerQty: 12, physicalPcs: 6,
  storage: 'Notmatch · NOM-01', enteredAt: new Date('2026-12-28T20:00:00Z'), picIn: 'Budi', exitedAt: null, picOut: '', note: 'Available', origin: null, box: null, ...over,
});
const recap = (over: Partial<Recap> = {}): Recap => ({
  rows: [row('s2'), row('s1', { exitedAt: new Date('2026-12-28T20:00:00Z'), picOut: 'Sari', note: 'QC Ulang' })],
  counts: { AVAILABLE: 1, OUT: 60, ALL: 61 }, page: 1, pageCount: 2, ...over,
});
const open = (query: string, data: Recap | null = recap(), error: string | null = null) =>
  render(<StorageRecap filter={parseStayFilter(new URLSearchParams(query))} recap={data} error={error} />);
const link = (name: string | RegExp) => new URL(screen.getByRole('link', { name }).getAttribute('href')!, 'http://wrms');

afterEach(cleanup);

describe('Rekap Stock Control (Issue #121)', () => {
  it('menampilkan periode yang masih ada dan yang sudah keluar', () => {
    open('view=ALL');
    const [, available, out] = screen.getAllByRole('row');
    expect(within(available).getByText('Available')).toBeInTheDocument();
    expect(within(available).getByText('6/12 pcs')).toBeInTheDocument();
    expect(within(available).getByText('Budi')).toBeInTheDocument();
    // 20.00 UTC sudah tanggal 29 di WIB.
    expect(within(out).getAllByText(/29\/12\/26/)).toHaveLength(2);
    expect(within(out).getByText('Sari')).toBeInTheDocument();
    expect(within(out).getByText('QC Ulang')).toBeInTheDocument();
  });

  it('pindah status, halaman berikutnya, dan export membawa filter yang sama', () => {
    open('view=ALL&q=kaos&from=2026-12-01');
    expect(screen.getByRole('link', { name: 'All (61)' })).toHaveAttribute('aria-current', 'page');
    expect(Object.fromEntries(link('Out (60)').searchParams)).toEqual({ tab: 'rekap', view: 'OUT', q: 'kaos', from: '2026-12-01' });
    expect(link(/Berikutnya/).searchParams.get('page')).toBe('2');
    expect(link(/Berikutnya/).searchParams.get('q')).toBe('kaos');
    expect(Object.fromEntries(link('Export Excel').searchParams)).toEqual({ view: 'ALL', q: 'kaos', from: '2026-12-01' });
  });

  it('filter yang salah menampilkan pesannya tanpa tabel dan export', () => {
    open('', null, 'Tanggal awal tidak boleh melewati tanggal akhir.');
    expect(screen.getByRole('alert')).toHaveTextContent('Tanggal awal');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Export Excel' })).toBeNull();
  });
});
