import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { StorageBins } from '@/components/storage/storage-bins';
import { selectBins, type BinFilter } from '@/lib/storage';
import type { BinItem, StorageBin } from '@/services/storage-service';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/ui/action-gate', () => ({ useCanPerform: () => true }));

const bin = (code: string, binType: StorageBin['binType'], currentOccupancy = 0, level: number | null = null): StorageBin => ({
  id: code, code, label: `Label ${code}`, binType, currentOccupancy, zone: level && 1, rack: level && 2, level, createdAt: new Date(0), updatedAt: new Date(0),
});
const bins = [bin('BIN-OS-001', 'OUTBOUND_STAGING', 4), bin('NOM-01-02-03', 'NOT_MATCH', 0, 3), bin('LOG-01-02-03', 'KEEP_LOG', 6, 3)];
const item = (n: number, over: Partial<BinItem> = {}): BinItem => ({
  id: `i${n}`, sku: `SKU${n}`, productName: 'Kaos kaki', quantity: 1, pcsPerQty: null, physicalPcs: null, packageContent: null, arrival: null, origin: null,
  tradeType: 'TD', currentGrade: 'GRADE_D', packingStatus: 'NOT_APPLICABLE', scBoxId: null, returnOrder: { rmaNumber: `RMA${n}` }, instructions: [], box: null, ...over,
});
const open = (over: Partial<BinFilter> = {}, contents: BinItem[] = []) => {
  const filter = { q: '', type: '', bin: null, ...over };
  render(<StorageBins filter={filter} selection={selectBins(bins, filter)} contents={contents} />);
};
const hrefs = (nav: string) => within(screen.getByRole('navigation', { name: nav })).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

afterEach(cleanup);

describe('tab Per Bin (Issue #143)', () => {
  it('langsung menampilkan semua bin storage, tanpa bin staging', () => {
    open();
    expect(hrefs('Filter storage')).toEqual([
      ['Semua · 2 bin', '/storage'],
      ['Keep Log · 6', '/storage?type=KEEP_LOG'],
      ['Notmatch · 0', '/storage?type=NOT_MATCH'],
    ]);
    expect(screen.getByRole('link', { name: 'Semua · 2 bin' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: 'Semua storage' })).toBeInTheDocument();
    expect(screen.getByText('2 bin · 6 qty')).toBeInTheDocument();
    expect(screen.queryByText(/Staging|BIN-OS-001/)).toBeNull();
  });

  it('judul, jumlah, dan isi tabel mengikuti tipe yang dipilih', () => {
    open({ type: 'KEEP_LOG' });
    expect(screen.getByRole('heading', { name: 'Keep Log' })).toBeInTheDocument();
    expect(screen.getByText('1 bin · 6 qty')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Keep Log · 6' })).toHaveAttribute('aria-current', 'page');
    const [, row] = screen.getAllByRole('row');
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['LOG-01-02-03', 'Keep Log', 'Label LOG-01-02-03', '1-2-3', '6']);
  });

  it('isi bin terbuka tepat di bawah barisnya, dan ditutup tanpa mengubah filter', () => {
    open({ bin: 'LOG-01-02-03' }, [
      item(1, { instructions: [{ ticketNumber: 'TKT-1' }] }),
      item(2, { origin: 'Follow-up #2 · Kelengkapan' }),
      item(3, { packingStatus: 'PENDING_PACKING' }),
    ]);
    const code = screen.getByRole('link', { name: 'LOG-01-02-03' });
    expect(code).toHaveAttribute('aria-expanded', 'true');
    expect(code).toHaveAttribute('href', '/storage');
    const contents = screen.getByRole('region', { name: 'Isi LOG-01-02-03' });
    expect(code.closest('tr')!.nextElementSibling).toContainElement(contents);
    expect(within(contents).getByText('TKT-1')).toBeInTheDocument();
    expect(within(contents).getByText('Follow-up #2 · Kelengkapan')).toBeInTheDocument();
    // Yang sudah diserahkan ke Packer tidak bisa disatukan lagi di rak.
    expect(within(contents).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Ubah box RMA1', 'Ubah box RMA2']);
    expect(screen.getByRole('link', { name: 'NOM-01-02-03' })).toHaveAttribute('href', '/storage?bin=NOM-01-02-03');
  });

  it('hasil pencarian mempertahankan kata kuncinya saat bin dibuka dan ditutup', () => {
    open({ q: '01-02' });
    expect(screen.getByRole('link', { name: 'LOG-01-02-03' })).toHaveAttribute('href', '/storage?q=01-02&bin=LOG-01-02-03');
    expect(screen.getByRole('link', { name: 'Semua · 2 bin' })).not.toHaveAttribute('aria-current');
    cleanup();

    open({ q: 'log' });
    expect(screen.getByText('Bin ini masih kosong.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'LOG-01-02-03' })).toHaveAttribute('href', '/storage?q=log&bin=');
  });

  it('kode yang tidak ada diberi keterangan, dan pencariannya bisa dihapus', () => {
    open({ q: 'xyz' });
    expect(screen.getByText('Tidak ada bin storage dengan kode “xyz”.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hapus pencarian' })).toHaveAttribute('href', '/storage');
  });
});
