import React from 'react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ShipmentQcFormCard } from '@/components/inspection/shipment-qc-form-card';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

const option = (optionType: 'CATEGORY' | 'ACTION', code: string, label: string) => ({
    id: code, optionType, code, label, description: null, defaultBinType: null, isActive: true, sortOrder: 0,
});
const record = {
    id: 'r1', shipmentId: null, grade: 'GRADE_B' as const, qcCategoryCode: 'KEEP_WH', qcCategoryLabel: 'Keep WH',
    qcActionCode: null, qcActionLabel: null, physicalCondition: 'Charger tidak ada.', notes: null, inspectedAt: new Date(),
    photoUrls: ['/uploads/qc/a.jpg'], matchesSystem: true, physicalQuantity: 1, systemQuantity: 2, goodsType: 'NCG' as const,
    sealIntact: true, itemDamaged: false, functionCheck: 'NORMAL' as const, isComplete: false, matchesDescription: true,
};

function renderForm(props: { records?: (typeof record)[]; startBlank?: boolean } = {}) {
    const item = {
        id: 'i1', sku: 'SKU-1', productName: 'Kipas', quantity: props.records ? 1 : 2, tradeType: 'TD' as const,
        ownershipType: 'FIRST_PARTY' as const, merchantName: null, conditionNotes: null, currentGrade: null,
        currentBinId: null, inspectionRecords: props.records ?? [],
    };
    render(
        <ShipmentQcFormCard
            order={{
                id: 'o1', rmaNumber: 'RMA1', trackingNumber: 'JNE1', courierName: 'JNE', senderName: 'Budi', senderContact: '',
                tradeType: 'TD', koliCount: 1, notes: null, status: 'UNDER_INSPECTION', isHandoverComplete: true,
                handoverAt: null, receivedAt: new Date(), returnItems: [item],
            }}
            item={item}
            shipment={null}
            qcCategories={[option('CATEGORY', 'KEEP_WH', 'Keep WH'), option('CATEGORY', 'BKP', 'BKP')]}
            qcActions={[option('ACTION', 'RETURN_TO_MP', 'Send MP')]}
            startBlank={props.startBlank}
            returnHref="/inspection"
        />
    );
}

const checkedCount = () => screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked).length;
const pick = (group: string, label: string) =>
    fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('radio', { name: label }));
const submit = () => fireEvent.click(screen.getByRole('button', { name: /Hasil QC/ }));

function fillChecks(quantity: string) {
    fireEvent.change(screen.getByLabelText('Qty fisik'), { target: { value: quantity } });
    pick('Barang sesuai sistem', 'Ya');
    pick('Jenis barang', 'NCG');
    pick('Kemasan / segel', 'Utuh');
    pick('Kondisi barang', 'Bagus');
    pick('Fungsi', 'Normal');
    pick('Kelengkapan', 'Lengkap');
    pick('Sesuai alasan customer', 'Ya');
}

const fetchMock = vi.fn();
beforeEach(() => {
    push.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('ShipmentQcFormCard', () => {
    it('dibuka tanpa isian dan tidak terkirim sebelum lengkap', () => {
        renderForm();
        expect(checkedCount()).toBe(0);
        expect(screen.getByLabelText('Qty fisik')).toHaveValue(null);
        expect(screen.getByLabelText('Catatan QC')).toHaveValue('');
        expect(screen.queryByRole('button', { name: /Print/ })).not.toBeInTheDocument();

        submit();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent('11 isian belum lengkap.');
        expect(screen.getByText('Tujuan barang belum dipilih.')).toBeInTheDocument();
    });

    it('memberi tahu selisih qty dan mengirim tujuan yang terakhir dipilih', async () => {
        renderForm();
        fillChecks('1');
        expect(screen.getByText('Qty kurang 1 pcs dari sistem.')).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Catatan QC'), { target: { value: 'Kurang satu.' } });

        // Satu foto gagal, foto lainnya tetap tersimpan.
        fetchMock
            .mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Ukuran foto maksimal 5 MB per file.' }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ url: '/uploads/qc/b.jpg' }) });
        fireEvent.change(screen.getByLabelText(/Pilih \/ Ambil Foto QC/), {
            target: { files: [new File(['a'], 'a.jpg'), new File(['b'], 'b.jpg')] },
        });
        expect(await screen.findByAltText('Foto QC 1')).toHaveAttribute('src', '/uploads/qc/b.jpg');
        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('a.jpg (Ukuran foto maksimal 5 MB per file.)'));

        fireEvent.click(screen.getByRole('radio', { name: 'BKP' }));
        fireEvent.click(screen.getByRole('radio', { name: 'Send MP' }));
        fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ data: {} }) });
        submit();
        await waitFor(() => expect(push).toHaveBeenCalledWith('/inspection'));

        const body = JSON.parse(fetchMock.mock.lastCall![1].body);
        expect(body.destination).toEqual({ type: 'SHIP_OUT', actionCode: 'RETURN_TO_MP' });
        expect(body.checks.physicalQuantity).toBe(1);
        expect(body.photoUrls).toEqual(['/uploads/qc/b.jpg']);
    });

    it('mengisi ulang hasil yang diedit, tetapi QC ulang dimulai kosong', () => {
        renderForm({ records: [record] });
        expect(checkedCount()).toBe(8);
        expect(screen.getByLabelText('Qty fisik')).toHaveValue(1);
        expect(screen.getByText('dari 2 pcs di sistem')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Print/ })).toBeInTheDocument();
        cleanup();

        renderForm({ records: [record], startBlank: true });
        expect(checkedCount()).toBe(0);
        expect(screen.getByText('dari 2 pcs di sistem')).toBeInTheDocument();
    });
});
