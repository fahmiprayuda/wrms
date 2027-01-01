import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RoleProvider } from '@/components/ui/action-gate';
import { ScChecklistTab } from '@/components/warehouse-handover/sc-checklist-tab';
import type { ScChecklistManifest } from '@/types/views';

const router = { refresh: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const manifest = (physicalPcs: number | null): ScChecklistManifest => ({
    id: 'm1',
    manifestNumber: 'SC-MNF-1',
    createdAt: new Date('2026-12-28T03:00:00Z'),
    receivedByScName: 'Budi',
    handedOverBy: { id: 'qc-1', name: 'Dewi' },
    entries: [
        {
            orderId: 'o1',
            returnItemId: 'i1',
            arrivalIds: ['s1'],
            onOrder: true,
            origin: null,
            rmaNumber: 'RMA1',
            awbs: ['AWB1'],
            isReQc: false,
            box: null,
            weightKg: null,
            quantity: 1,
            physicalPcs,
            items: [
                {
                    id: 'i1', sku: 'SKU1', productName: 'Kaos kaki isi 12', quantity: 1,
                    pcsPerQty: physicalPcs === null ? null : 12, physicalPcs, storage: 'Keep WH', notes: '',
                },
            ],
        },
    ],
});
const pics = [{ id: 'sc-1', name: 'Budi' }, { id: 'sc-2', name: 'Sari' }, { id: 'qc-1', name: 'Dewi' }];
const open = (physicalPcs: number | null) =>
    render(
        <RoleProvider role="OPERATOR">
            <ScChecklistTab manifests={[manifest(physicalPcs)]} pics={pics} currentUserId="sc-1" onDone={() => {}} />
        </RoleProvider>
    );
const tick = () => screen.getByLabelText('RMA1 cocok');
const fetchMock = vi.fn();
const finish = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Selesai Checklist' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ya, Selesaikan' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    return JSON.parse(fetchMock.mock.lastCall![1].body).entries;
};

beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ message: 'Selesai.' }) });
    vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
});

describe('ScChecklistTab: isi per qty (Issue #115)', () => {
    it('menampilkan isi dan mengirimnya bersama centang', async () => {
        open(6);
        expect(screen.getByText('6/12 pcs')).toBeInTheDocument();
        fireEvent.click(tick());
        expect(await finish()).toEqual([{ result: 'MATCH', returnItemId: 'i1', countedQty: 1, countedPcs: 6 }]);
    });

    it('mencatat Isi beda dengan hasil hitungan', async () => {
        open(6);
        fireEvent.click(screen.getByRole('button', { name: 'Selisih' }));
        fireEvent.click(screen.getByLabelText('Isi beda'));
        fireEvent.change(screen.getByLabelText('Isi fisik (pcs)'), { target: { value: '5' } });
        fireEvent.change(screen.getByLabelText('Catatan selisih'), { target: { value: 'plastiknya sobek' } });
        fireEvent.click(screen.getByRole('button', { name: 'Simpan Selisih' }));
        expect(await finish()).toEqual([
            { result: 'MISMATCH', returnItemId: 'i1', reasons: ['PCS'], countedPcs: 5, note: 'plastiknya sobek' },
        ]);
    });

    it('barang tanpa data isi tidak punya pilihan Isi beda', () => {
        open(null);
        fireEvent.click(screen.getByRole('button', { name: 'Selisih' }));
        expect(screen.getByLabelText('Qty beda')).toBeInTheDocument();
        expect(screen.queryByLabelText('Isi beda')).toBeNull();
    });

    it('centang yang tersimpan hilang bila QC mengubah isinya', () => {
        open(6);
        fireEvent.click(tick());
        cleanup();
        open(6);
        expect(tick()).toBeChecked();
        cleanup();
        open(12);
        expect(tick()).not.toBeChecked();
    });
});

describe('ScChecklistTab: PIC In (Issue #121)', () => {
    const sentPic = () => JSON.parse(fetchMock.mock.lastCall![1].body).picId;

    it('default-nya akun yang login', async () => {
        open(null);
        fireEvent.click(tick());
        await finish();
        expect(sentPic()).toBe('sc-1');
    });

    it('bisa diganti petugas lain, kecuali yang menyerahkan barangnya', async () => {
        open(null);
        const select = screen.getByLabelText('PIC In');
        expect([...(select as HTMLSelectElement).options].map((o) => o.text)).toEqual(['Budi', 'Sari']);
        fireEvent.change(select, { target: { value: 'sc-2' } });
        fireEvent.click(tick());
        await finish();
        expect(sentPic()).toBe('sc-2');
    });
});

describe('ScChecklistTab: satu box (Issue #123)', () => {
    it('SC membetulkan tanda box dari checklist', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ message: 'Box diubah.' }) });
        vi.stubGlobal('fetch', fetchMock);
        const m = manifest(12);
        const [first] = m.entries;
        const box = { id: 'b1', rmaNumbers: ['RMA1', 'RMA2'] };
        m.entries = [
            { ...first, box },
            { ...first, box, returnItemId: 'i2', rmaNumber: 'RMA2', items: [{ ...first.items[0], id: 'i2' }] },
            { ...first, returnItemId: 'i3', rmaNumber: 'RMA3', items: [{ ...first.items[0], id: 'i3' }] },
        ];
        render(
            <RoleProvider role="OPERATOR">
                <ScChecklistTab manifests={[m]} pics={pics} currentUserId="sc-1" onDone={vi.fn()} />
            </RoleProvider>
        );
        expect(screen.getByText('Box 1/2')).toBeInTheDocument();
        const change = async (rma: string, option: string) => {
            fireEvent.click(screen.getByRole('button', { name: `Ubah box ${rma}` }));
            const select = screen.getByLabelText(`Box ${rma}`) as HTMLSelectElement;
            fetchMock.mockClear();
            fireEvent.change(select, { target: { value: [...select.options].find((o) => o.text === option)!.value } });
            await waitFor(() => expect(fetchMock).toHaveBeenCalled());
            expect(fetchMock.mock.lastCall![0]).toBe('/api/sc-box');
            return JSON.parse(fetchMock.mock.lastCall![1].body);
        };
        expect(await change('RMA2', 'Box sendiri')).toEqual({ action: 'LEAVE', returnItemId: 'i2' });
        expect(await change('RMA3', 'Satu box dengan RMA1')).toEqual({ action: 'JOIN', returnItemId: 'i3', withItemId: 'i1' });
        await waitFor(() => expect(router.refresh).toHaveBeenCalled());
        vi.unstubAllGlobals();
    });
});
