import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ReportChart } from '@/components/daily-report/report-chart';
import { ReportTable, type OpenCell } from '@/components/daily-report/report-table';
import { buildPeriods, buildReport, type ArrivalFact, type CaseFact, type ReportFilter, type StockFact } from '@/lib/daily-report';

const wib = (text: string) => new Date(`${text.replace(' ', 'T')}:00+07:00`);
const now = wib('2026-12-31 10:00');
const filter: ReportFilter = { view: 'day', from: '2026-12-30', to: '2026-12-31' };

const arrival = (n: number, over: Partial<ArrivalFact> = {}): ArrivalFact => ({
  id: `a${n}`,
  rmaNumber: `RMA-${String(n).padStart(3, '0')}`,
  arrivedAt: wib('2026-12-30 14:32'),
  koli: 1,
  sentToQcAt: null,
  firstQcAt: null,
  cancelled: false,
  ...over,
});
const lost: CaseFact = { arrivalId: 'a3', rmaNumber: 'RMA-003', openedAt: wib('2026-12-30 15:00'), closedAt: wib('2026-12-31 09:00'), lost: true, sentToQcAt: null };
const stock: StockFact[] = [
  { rmaNumber: 'RMA-008', enteredAt: wib('2026-12-01 09:00'), exitedAt: null },
  { rmaNumber: 'RMA-009', enteredAt: wib('2026-12-30 09:00'), exitedAt: wib('2026-12-31 09:00') },
];
const rowsOf = (arrivals: ArrivalFact[], cases: CaseFact[] = [], f = filter) => buildReport(buildPeriods(f, now), { arrivals, cases, reQc: [], stock, shipped: [] });

const sample = () => rowsOf([arrival(1, { koli: 2, firstQcAt: wib('2026-12-31 08:00') }), arrival(2, { sentToQcAt: wib('2026-12-30 15:00') }), arrival(3)], [lost]);
const show = (rows = sample(), open: OpenCell | null = null) => render(<ReportTable filter={filter} rows={rows} open={open} />);
const row = (name: RegExp) => screen.getByRole('row', { name });
const base = '/daily-report?view=day&from=2026-12-30&to=2026-12-31';

describe('ReportTable (Issue #131)', () => {
  it('menampilkan yang terbaru di atas, dan menandai hari yang masih berjalan', () => {
    show();
    expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Kamis, 31 Des 2026berjalan', 'Rabu, 30 Des 2026', 'Total']);
  });

  it('angkanya membuka daftar RMA, nol tidak bisa diklik', () => {
    show();
    const wednesday = within(row(/Rabu, 30 Des/));
    expect(wednesday.getByRole('link', { name: 'Inbound Rabu, 30 Des 2026: 3 paket' })).toHaveAttribute('href', `${base}&open=2026-12-30.inbound`);
    expect(wednesday.getByRole('link', { name: 'Pending QC, masih di Inbound Rabu, 30 Des 2026: 1 paket' })).toHaveTextContent('1 di Inbound');
    expect(wednesday.queryByRole('link', { name: /^Done QC/ })).toBeNull();
    expect(row(/Rabu, 30 Des/)).toHaveTextContent('4 koli');
    expect(within(row(/Kamis, 31 Des/)).getByRole('link', { name: /hilang/ })).toHaveTextContent('1 hilang');
  });

  it('Stock Control menulis sisa stoknya, dengan yang masuk dan keluar di bawahnya', () => {
    show();
    const cells = (name: RegExp) => within(row(name)).getAllByRole('cell')[5].textContent;
    expect([cells(/Rabu, 30 Des/), cells(/Kamis, 31 Des/)]).toEqual(['21 masuk', '11 keluar']);
    expect(screen.getByRole('link', { name: 'Stock Control Rabu, 30 Des 2026: 2 barang' })).toHaveAttribute('href', `${base}&open=2026-12-30.stock`);
    expect(screen.getByRole('link', { name: 'Stock Control, keluar Kamis, 31 Des 2026: 1 barang' })).toBeInTheDocument();
  });

  it('daftarnya memuat sebanyak angkanya, tiap nomor membuka Detail RMA, dan angkanya menutup daftar itu', () => {
    show(sample(), { date: '2026-12-30', key: 'inbound', page: 1 });
    const list = screen.getByRole('region', { name: 'Inbound · Rabu, 30 Des 2026' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['RMA-00114.32 WIB', 'RMA-00214.32 WIB', 'RMA-00314.32 WIB']);
    expect(within(list).getByRole('link', { name: 'RMA-001' })).toHaveAttribute('href', '/rma/RMA-001');
    expect(within(list).getByRole('heading')).toHaveTextContent('Inbound · Rabu, 30 Des 2026 (3 paket)');
    const number = screen.getByRole('link', { name: 'Inbound Rabu, 30 Des 2026: 3 paket' });
    expect(number).toHaveAttribute('aria-expanded', 'true');
    expect(number).toHaveAttribute('href', base);
  });

  it('daftar yang panjang dibagi per halaman, dan halaman di luar batas memakai yang terakhir', () => {
    const rows = rowsOf(Array.from({ length: 150 }, (_, i) => arrival(i + 1)));
    const { rerender } = show(rows, { date: '2026-12-30', key: 'inbound', page: 1 });
    expect(screen.getAllByRole('listitem')).toHaveLength(100);
    expect(screen.getByRole('link', { name: 'Berikutnya →' })).toHaveAttribute('href', `${base}&open=2026-12-30.inbound&page=2`);
    rerender(<ReportTable filter={filter} rows={rows} open={{ date: '2026-12-30', key: 'inbound', page: 99 }} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(50);
    expect(screen.getByText('Halaman 2 dari 2')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Berikutnya →' })).toBeNull();
  });

  it('total tidak menjumlahkan sisa di akhir hari', () => {
    show();
    const cells = within(row(/^Total/)).getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(['34 koli', '1', '0', '-', '-1 baru1 hilang', '-1 masuk1 keluar', '0']);
    expect(screen.getByText('Pending QC, Investigasi, dan Stock Control adalah sisa di akhir hari, jadi tidak dijumlahkan.')).toBeInTheDocument();
  });

  it('satu periode tidak perlu baris total', () => {
    show(rowsOf([arrival(1)], [], { ...filter, from: '2026-12-31' }));
    expect(screen.queryByRole('row', { name: /^Total/ })).toBeNull();
  });
});

describe('ReportChart (Issue #131)', () => {
  const many = (total: number) => Array.from({ length: total }, (_, i) => ({ rmaNumber: `RMA-${i}`, at: now }));
  /** Angka sumbu grafik masuk-keluar, lalu grafik stok. */
  const axes = () =>
    [...document.querySelectorAll('.sticky [aria-hidden]')].map((axis) => [...axis.querySelectorAll('span:not(.invisible)')].map((s) => s.textContent));

  it('menyebut yang masuk, keluar, dan sisa stoknya tiap periode, dari yang paling lama', () => {
    render(<ReportChart view="day" rows={sample()} />);
    const bars = screen.getByRole('list', { name: 'Barang masuk, keluar, dan stok per periode' });
    expect(within(bars).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual([
      'Rabu, 30 Des 2026: Inbound 3 paket, Done QC 0 paket, Outbound 0 RMA, Stock Control 2 barang',
      'Kamis, 31 Des 2026: Inbound 0 paket, Done QC 1 paket, Outbound 0 RMA, Stock Control 1 barang',
    ]);
    expect(screen.getByText('Masuk dan keluar').parentElement).toHaveTextContent('3 paket masuk, 0 RMA keluar');
    expect(screen.getByText('Stok di Stock Control').parentElement).toHaveTextContent('dari 2 jadi 1 barang');
    expect(screen.getByText('Warna muda: masih berjalan')).toBeInTheDocument();
  });

  it.each([
    [0, ['0', '1']],
    [3, ['0', '1', '2', '3']],
    [19, ['0', '5', '10', '15', '20']],
    [4089, ['0', '1.000', '2.000', '3.000', '4.000', '5.000']],
  ])('sumbunya bulat dan muat untuk %i paket', (total, ticks) => {
    const [first, ...rest] = rowsOf([]);
    render(<ReportChart view="day" rows={[{ ...first, entries: { ...first.entries, inbound: many(total) } }, ...rest]} />);
    expect(axes()[0]).toEqual(ticks);
  });

  it('stok punya sumbu sendiri, jadi stok yang besar tidak membuat batang masuk dan keluar rata', () => {
    const [first, ...rest] = rowsOf([arrival(1), arrival(2), arrival(3)]);
    render(<ReportChart view="day" rows={[{ ...first, entries: { ...first.entries, stock: many(4089) } }, ...rest]} />);
    expect(axes()).toEqual([['0', '1', '2', '3'], ['0', '2.000', '4.000', '6.000']]);
  });
});
