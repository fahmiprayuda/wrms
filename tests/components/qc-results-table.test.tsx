import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QcResultsTable } from '@/components/inspection/qc-results-table';
import { RoleProvider } from '@/components/ui/action-gate';
import type { QcResultRecord } from '@/types/views';

const LOCK = 'Barang sudah diserahkan ke Stock Control dan menunggu checklist.';

const record = (rmaNumber: string, lock: string | null) =>
    ({
        id: rmaNumber, shipmentId: null, shipment: null, grade: 'GRADE_A', lock, history: [], photoUrls: [],
        qcCategoryCode: 'KEEP_WH', qcCategoryLabel: 'Keep WH', qcActionCode: null, qcActionLabel: null,
        physicalCondition: 'Kondisi bagus.', notes: null, inspectedAt: new Date(), inspector: { id: 'u1', name: 'Dewi' },
        matchesSystem: true, physicalQuantity: 1, systemQuantity: 1, pcsPerQty: 12, physicalPcs: 6, goodsType: 'NCG', expiryDate: null, serialNumbers: [], sealIntact: true, itemDamaged: false,
        functionCheck: 'NORMAL', isComplete: true, matchesDescription: true,
        item: { id: `item-${rmaNumber}`, sku: 'SKU-1', productName: `Kipas ${rmaNumber}`, quantity: 1 },
        order: { rmaNumber, orderItemId: null, status: 'GRADED', notes: null },
    }) as unknown as QcResultRecord;

const detail = () => screen.queryByRole('heading', { name: /QC Result — RMA1/ });

const show = (role: string) =>
    render(<RoleProvider role={role}><QcResultsTable records={[record('RMA1', null), record('RMA2', LOCK)]} /></RoleProvider>);

describe('QcResultsTable', () => {
    beforeEach(() => {
        // jsdom belum mendukung popover, jadi isi menu selalu dianggap tersembunyi (`hidden: true`).
        HTMLElement.prototype.hidePopover = vi.fn();
        show('QC_INSPECTOR');
    });
    afterEach(cleanup);

    it('klik baris membuka View', () => {
        fireEvent.click(screen.getByText('Kipas RMA1'));
        expect(detail()).toBeInTheDocument();
    });

    it('klik titik tiga dan nomor RMA tidak membuka View', () => {
        fireEvent.click(screen.getByRole('button', { name: 'Aksi RMA1' }));
        fireEvent.click(screen.getByRole('link', { name: 'RMA1' }));
        expect(detail()).toBeNull();
    });

    it('View di menu membuka detail lalu menutup menu', () => {
        fireEvent.click(screen.getAllByRole('button', { name: 'View', hidden: true })[0]);
        expect(detail()).toBeInTheDocument();
        expect(HTMLElement.prototype.hidePopover).toHaveBeenCalled();
    });

    it('Edit yang terkunci tidak bisa ditekan dan alasannya tertulis', () => {
        expect(screen.getAllByRole('link', { name: 'Edit', hidden: true })).toHaveLength(1);
        expect(screen.getByRole('button', { name: 'Edit', hidden: true })).toBeDisabled();
        expect(screen.getByText(LOCK)).toBeInTheDocument();
    });

    it('Edit tidak ada untuk peran yang tidak bisa membuka form QC (Issue #111)', () => {
        cleanup();
        show('REVERSE_LOGISTIC');
        expect(screen.queryAllByText('Edit')).toHaveLength(0);
        expect(screen.getAllByRole('button', { name: 'View', hidden: true })).toHaveLength(2);
    });
});
