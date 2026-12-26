import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ItemCompletionForm, type MasterPrefill } from '@/components/inspection/item-completion-form';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));

/** Tutup form lalu buka lagi, seperti refresh. */
const open = (prefill: MasterPrefill | null = null) => {
    cleanup();
    render(
        <ItemCompletionForm
            order={{ id: 'o1', rmaNumber: 'RMA1', trackingNumber: 'JNE1' }}
            prefill={prefill}
            blockedReason={null}
            report={null}
            returnHref="/inspection"
            userId="qc-1"
        />
    );
};
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
});

it('memulihkan data barang setelah refresh dan membuangnya setelah tersimpan', async () => {
    open();
    type(/Tipe Trade/, 'TC');
    type(/SKU/, 'SKU-1');
    type(/Nama Merchant/, 'Toko A');
    open();
    expect(screen.getByRole('status')).toHaveTextContent('Isian sebelumnya dipulihkan');
    expect(screen.getByLabelText(/Tipe Trade/)).toHaveValue('TC');
    expect(screen.getByLabelText(/SKU/)).toHaveValue('SKU-1');
    expect(screen.getByLabelText(/Nama Merchant/)).toHaveValue('Toko A');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
    fireEvent.submit(screen.getByRole('button', { name: /Simpan/ }).closest('form')!);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(window.localStorage).toHaveLength(0);
});

it('data Master Data yang baru di-import menggantikan isian manual', () => {
    open();
    type(/SKU/, 'SKU-SALAH');
    open({ tradeType: 'TD', items: [{ sku: 'SKU-MASTER', productName: 'Kipas', quantity: 2, merchantName: null }] });
    expect(screen.getByLabelText(/SKU/)).toHaveValue('SKU-MASTER');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
