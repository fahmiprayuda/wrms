import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QcPackerHandoverView } from '@/components/warehouse-handover/qc-packer-handover-view';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/ui/action-gate', () => ({ useCanPerform: () => true, useCanOpenPage: () => true, ActionNotice: () => null }));
vi.mock('@/lib/use-url-tab', async () => {
    const { useState } = await import('react');
    return { useUrlTab: (_: string, __: string[], initial: string) => useState(initial) };
});

const item = (id: string, rmaNumber: string, packageContent: 'ACCESSORY' | null = null) => ({
    id,
    sku: 'SKU-1',
    productName: 'Kipas',
    quantity: 1,
    pcsPerQty: null,
    physicalPcs: null,
    packageContent,
    arrival: packageContent && { shipmentType: 'SUPPLEMENTARY', shipmentSeq: 2 },
    returnOrder: { id: `o-${rmaNumber}`, rmaNumber, trackingNumber: `AWB-${rmaNumber}`, tradeType: 'CC' },
    dispositionActions: [{ actionType: 'RETURN_TO_MERCHANT' }],
});

afterEach(cleanup);

describe('Siap Diserahkan di QC → Packer (Issue #139)', () => {
    it('barang dari paket susulan menyebut isinya, supaya tidak terbaca sebagai satu unit produk', () => {
        render(
            <QcPackerHandoverView
                pendingItems={[item('i1', 'RMA1'), item('i2', 'RMA2', 'ACCESSORY')]}
                packerStaff={[]}
                waitingManifests={[]}
                historyManifests={[]}
            />
        );
        const rowOf = (rmaNumber: string) => screen.getByText(rmaNumber).closest('tr')!;
        expect(rowOf('RMA2')).toHaveTextContent('Follow-up #2 · Kelengkapan');
        expect(rowOf('RMA1')).not.toHaveTextContent('Main');
    });
});
