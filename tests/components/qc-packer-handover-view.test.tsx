import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QcPackerHandoverView } from '@/components/warehouse-handover/qc-packer-handover-view';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/ui/action-gate', () => ({ useCanPerform: () => true, useCanOpenPage: () => true, ActionNotice: () => null }));
vi.mock('@/lib/use-url-tab', async () => {
    const { useState } = await import('react');
    return { useUrlTab: (_: string, __: string[], initial: string) => useState(initial) };
});

const item = (rmaNumber: string, stockControlStays: { binCode: string | null }[]) => ({
    id: rmaNumber,
    sku: `SKU-${rmaNumber}`,
    productName: `Produk ${rmaNumber}`,
    quantity: 2,
    pcsPerQty: null,
    physicalPcs: null,
    returnOrder: { id: `o-${rmaNumber}`, rmaNumber, trackingNumber: `AWB-${rmaNumber}`, tradeType: 'CC' },
    dispositionActions: [{ actionType: 'RETURN_TO_MERCHANT' }],
    stockControlStays,
});
const rowOf = (rmaNumber: string) => within(screen.getByText(rmaNumber).closest('tr')!);

afterEach(cleanup);

describe('Siap Diserahkan di QC → Packer (Issue #133)', () => {
    it('hanya barang yang paket sebelumnya masih di Stock Control yang diminta diambil dulu', () => {
        render(
            <QcPackerHandoverView
                pendingItems={[item('RMA1', [{ binCode: 'BIN-CL-001' }]), item('RMA2', [{ binCode: null }]), item('RMA3', [])]}
                packerStaff={[]}
                waitingManifests={[]}
                historyManifests={[]}
            />
        );
        expect(rowOf('RMA1').getByText(/masih di BIN-CL-001/)).toBeTruthy();
        expect(rowOf('RMA2').getByText(/belum putaway/)).toBeTruthy();
        expect(rowOf('RMA3').queryByText(/Ambil dulu/)).toBeNull();
    });
});
