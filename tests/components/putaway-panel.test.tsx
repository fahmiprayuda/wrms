import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RoleProvider } from '@/components/ui/action-gate';
import { PutawayPanel } from '@/components/putaway/putaway-panel';
import type { PutawayItem } from '@/types/views';

const refresh = vi.fn();
const router = { refresh };
const params = new URLSearchParams();
vi.mock('next/navigation', () => ({
    useRouter: () => router,
    usePathname: () => '/putaway',
    useSearchParams: () => params,
}));

const item = (n: number): PutawayItem => ({
    id: `i${n}`,
    rmaNumber: `RMA${n}`,
    awbs: [`AWB${n}`],
    sku: `SKU${n}`,
    productName: `Produk ${n}`,
    quantity: 1,
    pcsPerQty: null,
    physicalPcs: null,
    graded: true,
    storageCode: 'NOT_MATCH',
    storage: 'Notmatch',
    binType: 'NOT_MATCH',
    notes: `Catatan QC ${n}`,
    scNotes: n === 1 ? 'dus penyok' : null,
    receivedAt: null,
    box: null,
    origin: null,
    arrivalId: null,
    claims: [],
});
const items = [item(1), item(2), item(3)];
const bins = [
    { id: 'b1', code: 'NOM-01-01-01', label: 'Rak 1', binType: 'NOT_MATCH' },
    { id: 'b2', code: 'NOM-01-01-02', label: 'Rak 2', binType: 'NOT_MATCH' },
];

const panel = (list = items, userId = 'u1', role = 'OPERATOR') => (
    <RoleProvider role={role}>
        <PutawayPanel items={list} bins={bins} awbPackages={[]} userId={userId} />
    </RoleProvider>
);
const scan = (...codes: string[]) => {
    for (const code of codes) {
        const input = screen.getByLabelText('Scan No RMA, AWB, atau rak');
        fireEvent.change(input, { target: { value: code } });
        fireEvent.submit(input.closest('form')!);
    }
};
const results = () => within(screen.getByRole('region', { name: 'Hasil scan' }));
const reply = (ok: boolean, body: object) => ({ ok, json: async () => body }) as Response;
const fetchMock = vi.fn();
const sentItems = () => JSON.parse(fetchMock.mock.lastCall![1].body).items;

beforeEach(() => {
    window.localStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
});

describe('PutawayPanel (Issue #101)', () => {
    it('hanya menyimpan barang yang sudah punya bin, sisanya tetap di daftar', async () => {
        render(panel());
        scan('RMA1', 'NOM-01-01-01', 'RMA2');
        expect(results().getByText('dus penyok')).toBeInTheDocument();
        fetchMock.mockResolvedValue(reply(true, { message: '1 barang disimpan.' }));
        fireEvent.click(screen.getByRole('button', { name: 'Simpan 1 Barang' }));
        await screen.findByText('1 barang disimpan.');
        expect(sentItems()).toEqual([{ returnItemId: 'i1', destinationBinId: 'b1' }]);
        expect(results().queryByText('RMA1')).toBeNull();
        expect(results().getByText('RMA2')).toBeInTheDocument();
        expect(screen.queryByLabelText('Pilih RMA1 SKU1')).toBeNull();
    });

    it('gagal menyimpan tidak menghapus daftar', async () => {
        render(panel());
        scan('NOM-01-01-01', 'RMA1');
        fetchMock.mockResolvedValue(reply(false, { error: 'RMA1: sudah disimpan.' }));
        fireEvent.click(screen.getByRole('button', { name: 'Simpan 1 Barang' }));
        await screen.findByText(/Belum ada yang tersimpan. RMA1/);
        expect(results().getByText('RMA1')).toBeInTheDocument();
    });

    it('koneksi terputus tidak mengklaim barang belum tersimpan', async () => {
        render(panel());
        scan('NOM-01-01-01', 'RMA1');
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
        refresh.mockClear();
        fireEvent.click(screen.getByRole('button', { name: 'Simpan 1 Barang' }));
        await screen.findByText(/Koneksi ke server terputus/);
        expect(screen.queryByText(/Belum ada yang tersimpan/)).toBeNull();
        expect(results().getByText('RMA1')).toBeInTheDocument();
        expect(refresh).toHaveBeenCalled();
    });

    it('daftar pulih setelah halaman dibuka ulang, tetapi tidak untuk petugas lain', () => {
        const first = render(panel());
        scan('RMA1', 'NOM-01-01-02', 'RMA3');
        first.unmount();
        const other = render(panel(items, 'u2'));
        expect(screen.queryByRole('region', { name: 'Hasil scan' })).toBeNull();
        other.unmount();
        render(panel());
        expect(results().getByText('NOM-01-01-02')).toBeInTheDocument();
        expect(results().getByText('Belum ada bin')).toBeInTheDocument();
    });

    it('barang yang sudah disimpan petugas lain dikeluarkan dengan pemberitahuan', () => {
        const { rerender } = render(panel());
        scan('RMA1', 'RMA2', 'NOM-01-01-01');
        rerender(panel(items.slice(1)));
        expect(screen.getByText(/dikeluarkan\s+dari daftar/)).toHaveTextContent('RMA1');
        expect(screen.getByRole('button', { name: 'Simpan 1 Barang' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
        expect(screen.queryByText(/dikeluarkan\s+dari daftar/)).toBeNull();
    });

    it('centang sama dengan scan, dan bin satu baris bisa diganti', () => {
        render(panel());
        expect(screen.getAllByRole('checkbox').every((c) => !(c as HTMLInputElement).checked)).toBe(true);
        scan('NOM-01-01-01');
        fireEvent.click(screen.getByLabelText('Pilih RMA2 SKU2'));
        expect(results().getByText('NOM-01-01-01')).toBeInTheDocument();
        fireEvent.click(screen.getByLabelText('Ganti bin RMA2 SKU2'));
        const editor = screen.getByLabelText('Bin baru RMA2 SKU2');
        fireEvent.change(editor, { target: { value: 'nom-01-01-02' } });
        fireEvent.submit(editor.closest('form')!);
        expect(results().getByText('NOM-01-01-02')).toBeInTheDocument();
        fireEvent.click(screen.getByLabelText('Hapus RMA2 SKU2 dari daftar'));
        expect(screen.queryByRole('region', { name: 'Hasil scan' })).toBeNull();
    });

    it('scan yang ditolak tetap terlihat walaupun scan berikutnya berhasil', async () => {
        fetchMock.mockResolvedValue(reply(true, { waiting: false, message: 'RMA9 sudah tersimpan di NOM-01-01-01.' }));
        render(panel());
        scan('RMA9', 'RMA1', 'BIN-XX-001');
        await waitFor(() => expect(screen.getByText('RMA9 sudah tersimpan di NOM-01-01-01.')).toBeInTheDocument());
        expect(screen.getByText('2 scan ditolak')).toBeInTheDocument();
        expect(results().getByText('RMA1')).toBeInTheDocument();
    });

    it('peran lain hanya bisa melihat dan mencari, juga lewat scan ke kolom cari', () => {
        render(panel(items, 'u1', 'QC_INSPECTOR'));
        expect(screen.getByRole('note')).toHaveTextContent('Hanya Operator atau Warehouse Lead yang bisa melakukan putaway.');
        expect(screen.getByRole('checkbox', { name: 'Pilih RMA1 SKU1' })).toBeDisabled();
        const search = screen.getByRole('searchbox');
        fireEvent.change(search, { target: { value: 'RMA1' } });
        fireEvent.keyDown(search, { key: 'Enter' });
        expect(screen.queryByRole('region', { name: 'Hasil scan' })).toBeNull();
        expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    });
});
