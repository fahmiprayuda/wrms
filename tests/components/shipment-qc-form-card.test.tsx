import React from 'react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ShipmentQcFormCard } from '@/components/inspection/shipment-qc-form-card';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

const option = (optionType: 'CATEGORY' | 'ACTION', code: string, label: string) => ({
    id: code, optionType, code, label, description: `Keterangan ${label}`, defaultBinType: optionType === 'CATEGORY' ? code : null, isActive: true, sortOrder: 0,
});
const record = {
    id: 'r1', shipmentId: null, grade: 'GRADE_B' as const, qcCategoryCode: 'KEEP_WH', qcCategoryLabel: 'Keep WH',
    qcActionCode: null, qcActionLabel: null, physicalCondition: 'Charger tidak ada.', notes: null, inspectedAt: new Date(),
    photoUrls: ['/uploads/qc/a.jpg'], matchesSystem: true, physicalQuantity: 1, systemQuantity: 2, goodsType: 'NCG' as const,
    sealIntact: true, itemDamaged: false, functionCheck: 'NORMAL' as const, isComplete: false, matchesDescription: true, packageContent: null,
    expiryDate: null as string | null, serialNumbers: [] as string[], pcsPerQty: null as number | null, physicalPcs: null as number | null,
};

interface FormProps {
    records?: (typeof record)[];
    startBlank?: boolean;
    owner?: string | null;
    shipmentSeq?: number;
    categories?: string[];
    /** Isi form sebagai putaran QC ulang pertama. */
    reQc?: boolean;
    /** Tambahkan paket susulan yang meminta QC ulang itu. */
    susulan?: boolean;
}

function renderForm(props: FormProps = {}) {
    const item = {
        id: 'i1', sku: 'SKU-1', productName: 'Kipas', quantity: props.records ? 1 : 2, pcsPerQty: null, physicalPcs: null, tradeType: 'TD' as const,
        ownershipType: 'FIRST_PARTY' as const, merchantName: null, conditionNotes: null, currentGrade: null,
        currentBinId: null, arrivalId: null, packageContent: null, mergedIntoId: null, inspectionRecords: props.records ?? [],
    };
    render(
        <ShipmentQcFormCard
            order={{
                id: 'o1', rmaNumber: 'RMA1', trackingNumber: 'JNE1', courierName: 'JNE', senderName: 'Budi', senderContact: '',
                tradeType: 'TD', koliCount: 1, notes: 'Klaim tidak bisa nyala', status: 'UNDER_INSPECTION', isHandoverComplete: true,
                handoverAt: null, receivedAt: new Date(), returnItems: [item],
                shipments: props.susulan
                    ? [{
                          id: 's2', shipmentSeq: 2, reQcSeq: 0, shipmentType: 'SUPPLEMENTARY', trackingNumber: 'JNE2', courierName: 'JNE',
                          koliCount: 1, handoverAt: new Date(), qcReceivedAt: new Date(), _count: { inspectionRecords: 0 },
                          mergeTicket: { id: 't1', ticketNumber: 'TKT-1', status: 'IN_PROGRESS', sentToQcAt: new Date(), qcDoneAt: null, returnItemId: 'i1' },
                      }]
                    : [],
            }}
            item={item}
            shipment={
                props.shipmentSeq || props.reQc
                    ? {
                          id: props.reQc ? 'round1' : `s${props.shipmentSeq}`, shipmentSeq: props.shipmentSeq ?? 1, reQcSeq: props.reQc ? 1 : 0,
                          shipmentType: props.reQc ? 'RE_QC' : 'MAIN', trackingNumber: 'JNE1', courierName: 'JNE', koliCount: 1, handoverAt: new Date(),
                          rlInstructionId: props.reQc ? 't1' : null,
                          rlInstruction: props.reQc
                              ? { ticketNumber: 'TKT-1', returnItemId: 'i1', reason: 'Merchant minta cek fungsi', createdBy: { name: 'Dewi' } }
                              : null,
                      }
                    : null
            }
            qcCategories={(props.categories ?? ['Keep WH', 'BKP']).map((label) => option('CATEGORY', label.toUpperCase().replace(' ', '_'), label))}
            qcActions={[option('ACTION', 'RETURN_TO_MP', 'Send MP')]}
            startBlank={props.startBlank}
            returnHref="/inspection"
            draftOwnerId={props.owner === undefined ? 'qc-1' : props.owner}
        />
    );
}

const checkedCount = () => screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked).length;
const pick = (group: string, label: string) =>
    fireEvent.click(within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name: label }));
/** Pilihan yang terpilih di satu pertanyaan. */
const answer = (group: string) =>
    within(screen.getByRole('radiogroup', { name: group })).queryByRole('radio', { checked: true })?.closest('label')?.textContent ?? null;
const saveButton = () => screen.getByRole('button', { name: /(Simpan|Update) hasil QC/ });
const submit = () => fireEvent.click(saveButton());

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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.localStorage.clear();
});

describe('ShipmentQcFormCard', () => {
    it('dibuka tanpa isian dan tidak bisa disimpan sebelum lengkap', () => {
        renderForm();
        expect(checkedCount()).toBe(0);
        expect(screen.getByLabelText('Qty fisik')).toHaveValue(null);
        expect(screen.getByLabelText('Catatan QC')).toHaveValue('');
        expect(screen.queryByRole('button', { name: /Print/ })).not.toBeInTheDocument();

        expect(saveButton()).toBeDisabled();
        expect(screen.getByText('Lengkapi 11 poin wajib lainnya untuk menyimpan.')).toBeInTheDocument();

        fillChecks('2');
        expect(screen.getByRole('progressbar', { name: 'Kelengkapan QC' })).toHaveAttribute('aria-valuenow', '8');
        expect(screen.getByText('Belum terisi: Catatan, Foto, Tujuan barang.')).toBeInTheDocument();
        expect(saveButton()).toBeDisabled();
    });

    it('QC ulang dibuka kosong, dengan alasan, yang meminta, dan hasil QC terakhir sebagai pembanding', () => {
        renderForm({ reQc: true, records: [{ ...record, inspectedAt: new Date('2026-12-01T03:00:00Z') }] });
        expect(screen.getByText('Form QC 1 (QC Ulang)')).toBeInTheDocument();
        expect(screen.getByLabelText('Qty fisik')).toHaveValue(null);
        const comparison = within(screen.getByRole('region', { name: 'Pembanding QC ulang' }));
        expect(comparison.getByText('Merchant minta cek fungsi')).toBeInTheDocument();
        expect(comparison.getByText(/diminta Dewi/)).toBeInTheDocument();
        expect(comparison.queryByText('Disatukan dengan')).toBeNull();
        expect(comparison.getByText(/Hasil QC terakhir: Keep WH/)).toBeInTheDocument();
        expect(comparison.getByText('Charger tidak ada.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Simpan hasil QC/ })).toBeDisabled();
        expect(screen.queryByText('Jumlah Koli')).toBeNull();
    });

    it('QC ulang menyebut paket yang disatukan dan mengirimnya bersama hasilnya (Issue #135, #139)', async () => {
        fetchMock.mockResolvedValue({ ok: true, json: async () => ({ url: '/uploads/qc/b.jpg' }) });
        renderForm({ reQc: true, susulan: true, records: [record] });
        const comparison = within(screen.getByRole('region', { name: 'Pembanding QC ulang' }));
        expect(comparison.getByText('Disatukan dengan')).toBeInTheDocument();
        expect(comparison.getByText('JNE2')).toBeInTheDocument();
        expect(screen.getByText('Hitung semua barang yang disatukan.')).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Qty fisik total'), { target: { value: '2' } });
        fireEvent.click(screen.getByRole('button', { name: 'Isi semua normal' }));
        pick('Jenis barang', 'NCG');
        pick('Sesuai alasan customer', 'Ya');
        fireEvent.change(screen.getByLabelText('Catatan QC'), { target: { value: 'Dua kedatangan lengkap.' } });
        fireEvent.click(screen.getByRole('radio', { name: 'Send MP' }));
        fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'b.jpg', { type: 'image/jpeg' })] } });
        await waitFor(() => expect(saveButton()).toBeEnabled());
        submit();
        await waitFor(() => expect(push).toHaveBeenCalled());
        expect(JSON.parse(fetchMock.mock.lastCall![1].body)).toMatchObject({
            shipmentId: 'round1',
            checks: { physicalQuantity: 2 },
            includedArrivalIds: ['s2'],
        });
    });

    it('Ringkasan Paket memuat data yang dicocokkan QC', () => {
        renderForm({ records: [record] });
        const summary = within(screen.getByRole('complementary', { name: 'Ringkasan Paket' }));
        for (const text of ['Kipas', 'SKU-1', 'RMA1', 'Klaim tidak bisa nyala', '2 qty', 'JNE1']) {
            expect(summary.getByText(text)).toBeInTheDocument();
        }
    });

    it('menolak qty yang salah langsung di kolomnya', () => {
        renderForm({ records: [record] });
        expect(saveButton()).toBeEnabled();
        fireEvent.change(screen.getByLabelText('Qty fisik'), { target: { value: '1.5' } });
        expect(screen.getByRole('alert')).toHaveTextContent('Qty fisik harus bilangan bulat.');
        expect(saveButton()).toBeDisabled();
    });

    it('tombol kurang dan tambah qty tidak turun di bawah 1', () => {
        renderForm();
        const minus = screen.getByRole('button', { name: 'Kurangi qty' });
        const plus = screen.getByRole('button', { name: 'Tambah qty' });
        expect(minus).toBeDisabled();
        fireEvent.click(plus);
        fireEvent.click(plus);
        expect(screen.getByLabelText('Qty fisik')).toHaveValue(2);
        fireEvent.click(minus);
        expect(screen.getByLabelText('Qty fisik')).toHaveValue(1);
        expect(minus).toBeDisabled();
    });

    it('Isi semua normal hanya mengisi yang kosong dan tidak menebak jenis barang atau alasan customer', () => {
        renderForm();
        pick('Kondisi barang', 'Rusak');
        fireEvent.click(screen.getByRole('button', { name: 'Isi semua normal' }));

        expect(screen.getByLabelText('Qty fisik')).toHaveValue(2);
        expect(answer('Kondisi barang')).toBe('Rusak');
        expect(answer('Barang sesuai sistem')).toBe('Ya');
        expect(answer('Kemasan / segel')).toBe('Utuh');
        expect(answer('Fungsi')).toBe('Normal');
        expect(answer('Kelengkapan')).toBe('Lengkap');
        expect(answer('Jenis barang')).toBeNull();
        expect(answer('Sesuai alasan customer')).toBeNull();
        expect(checkedCount()).toBe(5);
        expect(screen.getByRole('button', { name: 'Isi semua normal' })).toBeDisabled();
    });

    it('memberi tahu selisih qty dan mengirim tujuan yang terakhir dipilih', async () => {
        renderForm();
        fillChecks('1');
        expect(screen.getByText('Qty kurang 1 qty dari sistem.')).toBeInTheDocument();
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
        expect(screen.getByText('dari 2 qty di sistem')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Print/ })).toBeInTheDocument();
        cleanup();

        renderForm({ records: [record], startBlank: true });
        expect(checkedCount()).toBe(0);
        expect(screen.getByText('dari 2 qty di sistem')).toBeInTheDocument();
    });
});

describe('tanggal expired', () => {
    it('muncul untuk CG saja dan tidak terkirim setelah diganti ke NCG', async () => {
        renderForm({ records: [{ ...record, expiryDate: '2027-05-12T00:00:00.000Z' }] });
        expect(screen.queryByLabelText(/Tanggal expired/)).not.toBeInTheDocument();
        pick('Jenis barang', 'CG');
        expect(screen.getByLabelText(/Tanggal expired/)).toHaveValue('2027-05-12');

        fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Gagal.' }) });
        submit();
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        expect(JSON.parse(fetchMock.mock.lastCall![1].body).expiryDate).toBe('2027-05-12');
        await screen.findByText('Gagal.');

        pick('Jenis barang', 'NCG');
        submit();
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        expect(JSON.parse(fetchMock.mock.lastCall![1].body).expiryDate).toBeNull();
    });

    it('tidak menyimpan tanggal yang baru diketik sebagian', () => {
        renderForm({ records: [{ ...record }] });
        pick('Jenis barang', 'CG');
        Object.defineProperty(screen.getByLabelText(/Tanggal expired/), 'validity', { value: { badInput: true } });
        submit();
        expect(screen.getByRole('alert')).toHaveTextContent('Tanggal expired belum lengkap.');
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('isi per qty', () => {
    const openPcs = () => fireEvent.click(screen.getByRole('button', { name: /Isi per qty lebih dari 1 pcs/ }));
    const perQty = () => screen.getByLabelText(/^Isi per qty/);
    const total = () => screen.getByLabelText('Total pcs fisik');
    const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
    const complete = (name: string) => within(screen.getByRole('radiogroup', { name: 'Kelengkapan' })).getByRole('radio', { name });
    const sent = async () => {
        fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Gagal.' }) });
        submit();
        await screen.findByText('Gagal.');
        return JSON.parse(fetchMock.mock.lastCall![1].body);
    };

    it('tersembunyi untuk barang biasa, dan wajib berpasangan setelah diisi', async () => {
        renderForm({ records: [{ ...record, isComplete: true }] });
        expect(screen.queryByLabelText('Total pcs fisik')).toBeNull();
        expect(await sent()).toMatchObject({ pcsPerQty: null, physicalPcs: null });

        openPcs();
        expect(perQty()).toHaveFocus();
        expect(saveButton()).toBeEnabled();
        type(perQty(), '12');
        expect(screen.getByText('Seharusnya 12 pcs untuk 1 qty.')).toBeInTheDocument();
        expect(screen.getByText('Belum terisi: Total pcs fisik.')).toBeInTheDocument();
        expect(saveButton()).toBeDisabled();

        fireEvent.click(screen.getByRole('button', { name: 'Hapus isian pcs' }));
        expect(screen.queryByLabelText('Total pcs fisik')).toBeNull();
        expect(saveButton()).toBeEnabled();
    });

    it('isi yang kurang mengunci Kelengkapan, lalu mengembalikan jawaban petugas setelah dikoreksi', async () => {
        renderForm({ records: [{ ...record, isComplete: true }] });
        openPcs();
        type(perQty(), '12');
        type(total(), '6');
        expect(screen.getByText('Kurang 6 pcs dari 12.')).toBeInTheDocument();
        expect(answer('Kelengkapan')).toBe('Kurang');
        expect(complete('Lengkap')).toBeDisabled();
        expect(await sent()).toMatchObject({ pcsPerQty: 12, physicalPcs: 6, checks: { physicalQuantity: 1, isComplete: false } });

        type(total(), '14');
        expect(screen.getByText('Lebih 2 pcs dari 12.')).toBeInTheDocument();
        expect(answer('Kelengkapan')).toBe('Lengkap');
        expect(complete('Lengkap')).toBeEnabled();
    });

    it('menanyakan Kelengkapan lagi bila hasil yang diedit tadinya kurang isi', () => {
        renderForm({ records: [{ ...record, pcsPerQty: 12, physicalPcs: 6 }] });
        expect(total()).toHaveValue(6);
        expect(answer('Kelengkapan')).toBe('Kurang');
        type(total(), '12');
        expect(answer('Kelengkapan')).toBeNull();
        expect(screen.getByText('Belum terisi: Kelengkapan.')).toBeInTheDocument();
    });

    it('menolak total yang lebih kecil dari qty fisik', () => {
        renderForm({ records: [record] });
        type(screen.getByLabelText('Qty fisik'), '2');
        openPcs();
        type(perQty(), '12');
        type(total(), '1');
        expect(screen.getByRole('alert')).toHaveTextContent('Total pcs fisik tidak boleh lebih kecil dari qty fisik.');
    });

    it('QC ulang meneruskan isi per qty saja, dan Isi semua normal melengkapi totalnya', () => {
        renderForm({ reQc: true, records: [{ ...record, pcsPerQty: 12, physicalPcs: 6 }] });
        expect(perQty()).toHaveValue(12);
        expect(total()).toHaveValue(null);
        expect(within(screen.getByRole('region', { name: 'Pembanding QC ulang' })).getByText('6/12 pcs · 12 per qty')).toBeInTheDocument();
        expect(window.localStorage).toHaveLength(0);

        fireEvent.click(screen.getByRole('button', { name: 'Isi semua normal' }));
        expect(screen.getByLabelText('Qty fisik')).toHaveValue(2);
        expect(total()).toHaveValue(24);
        expect(answer('Kelengkapan')).toBe('Lengkap');
    });

    it('pulih setelah refresh', () => {
        renderForm();
        openPcs();
        type(perQty(), '12');
        type(total(), '18');
        cleanup();
        renderForm();
        expect(perQty()).toHaveValue(12);
        expect(total()).toHaveValue(18);
    });
});

describe('SN / IMEI', () => {
    const serial = (n: number) => screen.getByLabelText(`SN / IMEI ${n}`);
    /** Scanner mengetik kode ke kolom yang aktif, lalu Enter. */
    const scan = (code: string) => {
        const input = document.activeElement as HTMLInputElement;
        fireEvent.change(input, { target: { value: code } });
        fireEvent.keyDown(input, { key: 'Enter' });
    };

    it('bisa di-scan beruntun, ditambah, dihapus, dan pulih setelah refresh', () => {
        renderForm();
        expect(screen.queryByLabelText(/^SN \/ IMEI/)).not.toBeInTheDocument();
        pick('Jenis barang', 'NCG');
        serial(1).focus();
        scan('IMEI-1');
        expect(serial(2)).toHaveFocus();
        // Enter di baris kosong tidak menambah baris.
        fireEvent.keyDown(serial(2), { key: 'Enter' });
        expect(screen.queryByLabelText('SN / IMEI 3')).not.toBeInTheDocument();
        scan('IMEI-2');
        fireEvent.click(screen.getByRole('button', { name: 'Tambah SN / IMEI' }));
        // Baris 3 masih kosong, jadi dipakai dulu.
        expect(serial(3)).toHaveFocus();
        expect(screen.queryByLabelText('SN / IMEI 4')).not.toBeInTheDocument();
        scan('SN-1');

        fireEvent.click(screen.getByRole('button', { name: 'Hapus SN / IMEI 1' }));
        expect(serial(1)).toHaveValue('IMEI-2');

        cleanup();
        renderForm();
        expect(serial(1)).toHaveValue('IMEI-2');
        expect(serial(2)).toHaveValue('SN-1');
    });

    it('langsung memberi tahu kode yang dobel dan tidak mengirimnya', () => {
        renderForm({ records: [{ ...record, serialNumbers: ['IMEI-1'] }] });
        fireEvent.keyDown(serial(1), { key: 'Enter' });
        scan('imei-1');
        expect(screen.getByText('SN / IMEI imei-1 diisi dua kali.')).toBeInTheDocument();
        expect(saveButton()).toBeDisabled();
        expect(screen.getByText('Perbaiki isian yang bertanda merah untuk menyimpan.')).toBeInTheDocument();
    });

    it('tidak terkirim setelah jenis barang diganti ke CG', async () => {
        renderForm({ records: [{ ...record, serialNumbers: ['IMEI-1', 'IMEI-2'] }] });
        fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Gagal.' }) });
        submit();
        await screen.findByText('Gagal.');
        expect(JSON.parse(fetchMock.mock.lastCall![1].body).serialNumbers).toEqual(['IMEI-1', 'IMEI-2']);

        pick('Jenis barang', 'CG');
        expect(screen.queryByLabelText(/^SN \/ IMEI/)).not.toBeInTheDocument();
        submit();
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        expect(JSON.parse(fetchMock.mock.lastCall![1].body).serialNumbers).toEqual([]);
    });
});

it('pilihan tujuan tampil tanpa keterangan', () => {
    renderForm();
    expect(screen.getByRole('radio', { name: 'Keep WH' })).toBeInTheDocument();
    expect(screen.queryByText(/Keterangan/)).not.toBeInTheDocument();
});

describe('draft isian', () => {
    const notes = () => screen.getByLabelText('Catatan QC');
    const typeNotes = (value: string) => fireEvent.change(notes(), { target: { value } });
    /** Tutup form lalu buka lagi, seperti refresh. */
    const reopen = (props: FormProps = {}) => {
        cleanup();
        renderForm(props);
    };

    it('memulihkan semua isian setelah refresh', async () => {
        renderForm();
        fillChecks('2');
        pick('Jenis barang', 'CG');
        fireEvent.change(screen.getByLabelText(/Tanggal expired/), { target: { value: '2027-05-12' } });
        typeNotes('Dus penyok.');
        fireEvent.click(screen.getByRole('radio', { name: 'BKP' }));
        fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ url: '/uploads/qc/b.jpg' }) });
        fireEvent.change(screen.getByLabelText(/Pilih \/ Ambil Foto QC/), { target: { files: [new File(['b'], 'b.jpg')] } });
        await screen.findByAltText('Foto QC 1');

        reopen();
        expect(screen.getByRole('status')).toHaveTextContent('Isian sebelumnya dipulihkan');
        expect(screen.getByLabelText('Qty fisik')).toHaveValue(2);
        expect(screen.getByLabelText(/Tanggal expired/)).toHaveValue('2027-05-12');
        expect(notes()).toHaveValue('Dus penyok.');
        expect(screen.getByAltText('Foto QC 1')).toHaveAttribute('src', '/uploads/qc/b.jpg');
        expect(screen.getByRole('radio', { name: 'BKP' })).toBeChecked();
        expect(checkedCount()).toBe(8);
    });

    it('form yang belum disentuh tidak membuat draft', () => {
        renderForm();
        expect(window.localStorage).toHaveLength(0);
        reopen();
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('Mulai dari awal mengembalikan isian awal dan membuang draft', () => {
        const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
        vi.stubGlobal('confirm', confirm);
        renderForm({ records: [record] });
        typeNotes('Diubah.');
        reopen({ records: [record] });

        fireEvent.click(screen.getByRole('button', { name: 'Mulai dari awal' }));
        expect(notes()).toHaveValue('Diubah.');
        fireEvent.click(screen.getByRole('button', { name: 'Mulai dari awal' }));
        expect(notes()).toHaveValue('Charger tidak ada.');
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
        expect(window.localStorage).toHaveLength(0);
    });

    it('dibuang setelah tersimpan, tetapi tetap ada bila penyimpanan gagal', async () => {
        renderForm({ records: [record] });
        typeNotes('Diubah.');
        fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Gagal.' }) });
        submit();
        await screen.findByText('Gagal.');
        expect(window.localStorage).toHaveLength(1);

        fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
        submit();
        await waitFor(() => expect(push).toHaveBeenCalled());
        expect(window.localStorage).toHaveLength(0);
        // Ketikan terakhir sebelum pindah halaman tidak menghidupkan draft lagi.
        typeNotes('Terlambat.');
        expect(window.localStorage).toHaveLength(0);
    });

    it('tidak muncul untuk petugas, kedatangan, atau form terkunci', () => {
        renderForm({ shipmentSeq: 1 });
        typeNotes('Punya qc-1.');
        for (const other of [{ shipmentSeq: 1, owner: 'qc-2' }, { shipmentSeq: 2 }, { shipmentSeq: 1, owner: null }]) {
            reopen(other);
            expect(notes()).toHaveValue('');
        }
        reopen({ shipmentSeq: 1 });
        expect(notes()).toHaveValue('Punya qc-1.');
    });

    it('tidak dipakai bila sudah ada hasil QC baru atau form menjadi QC ulang', () => {
        renderForm({ records: [record] });
        typeNotes('Draft lama.');
        const saved = window.localStorage.getItem(window.localStorage.key(0)!)!;
        const key = window.localStorage.key(0)!;

        reopen({ records: [{ ...record, id: 'r2', physicalCondition: 'Hasil baru.' }] });
        expect(notes()).toHaveValue('Hasil baru.');

        window.localStorage.setItem(key, saved);
        reopen({ records: [record], startBlank: true });
        expect(notes()).toHaveValue('');
        expect(checkedCount()).toBe(0);
    });

    it('mengosongkan tujuan yang sudah dinonaktifkan', () => {
        renderForm();
        typeNotes('Dus penyok.');
        fireEvent.click(screen.getByRole('radio', { name: 'BKP' }));
        reopen({ categories: ['Keep WH'] });
        expect(notes()).toHaveValue('Dus penyok.');
        expect(checkedCount()).toBe(0);
    });

    it('draft rusak atau penyimpanan yang diblokir tidak merusak form', () => {
        renderForm();
        typeNotes('Dus penyok.');
        const key = window.localStorage.key(0)!;
        for (const broken of ['{', '{"base":"edit:","values":{"notes":1}}']) {
            window.localStorage.setItem(key, broken);
            reopen();
            expect(notes()).toHaveValue('');
        }

        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('diblokir'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('penuh'); });
        reopen();
        typeNotes('Tetap bisa diisi.');
        expect(notes()).toHaveValue('Tetap bisa diisi.');
    });
});

describe('form paket susulan (Issue #139)', () => {
    const target = {
        returnItemId: 'i1', place: 'Keep WH (rak KWH-01-01-01)', arrival: 'Main', quantity: 2, problem: null, ticketNumber: null, boxmates: [],
    };
    const claim = { itemId: 'i1', arrivalId: null, binType: 'KEEP_WH', binCode: 'KWH-01-01-01' as string | null, position: 'KWH-01-01-01', ticketNumber: null };

    function renderSusulan(over: { targets?: (typeof target)[]; claims?: (typeof claim)[] } = {}) {
        const main = {
            id: 'i1', sku: 'SKU-1', productName: 'Kipas', quantity: 2, pcsPerQty: null, physicalPcs: null, tradeType: 'TD' as const,
            ownershipType: 'FIRST_PARTY' as const, merchantName: null, conditionNotes: null, currentGrade: 'GRADE_A' as const, currentBinId: 'b1',
            arrivalId: null, packageContent: null, mergedIntoId: null, inspectionRecords: [{ ...record, shipmentId: 's1' }],
        };
        const susulan = {
            id: 's2', shipmentSeq: 2, reQcSeq: 0, shipmentType: 'SUPPLEMENTARY', trackingNumber: 'JNE2', courierName: 'JNE', koliCount: 1,
            handoverAt: new Date(), qcReceivedAt: new Date(), _count: { inspectionRecords: 0 },
        };
        render(
            <ShipmentQcFormCard
                order={{
                    id: 'o1', rmaNumber: 'RMA1', trackingNumber: 'JNE1', courierName: 'JNE', senderName: 'Budi', senderContact: '', tradeType: 'TD',
                    koliCount: 1, notes: 'Klaim tidak bisa nyala', status: 'DISPOSITION_PENDING', isHandoverComplete: true, handoverAt: null,
                    receivedAt: new Date(), returnItems: [main], shipments: [susulan],
                }}
                item={undefined}
                shipment={susulan}
                qcCategories={['Keep WH', 'BKP'].map((label) => option('CATEGORY', label.toUpperCase().replace(' ', '_'), label))}
                qcActions={[option('ACTION', 'RETURN_TO_MP', 'Send MP')]}
                reQcTargets={over.targets ?? [target]}
                storageClaims={over.claims ?? [claim]}
                returnHref="/inspection"
                draftOwnerId="qc-1"
            />
        );
    }
    const fillAll = async () => {
        fetchMock.mockResolvedValue({ ok: true, json: async () => ({ url: '/uploads/qc/b.jpg' }) });
        fillChecks('1');
        fireEvent.change(screen.getByLabelText('Catatan QC'), { target: { value: 'Charger saja.' } });
        fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'b.jpg', { type: 'image/jpeg' })] } });
        await screen.findByAltText('Foto QC 1');
    };

    it('qty hanya untuk paket itu, tidak dibandingkan sistem, dan Isi paket wajib', async () => {
        renderSusulan();
        expect(screen.getByText('Hitung barang di paket ini saja.')).toBeInTheDocument();
        expect(screen.queryByText(/qty di sistem/)).toBeNull();
        expect(screen.queryByText('Qty di sistem')).toBeNull();
        // Hasil barang pertama tidak ikut terbaca sebagai hasil paket ini.
        expect(screen.getByText('Belum di-QC')).toBeInTheDocument();
        await fillAll();
        fireEvent.click(screen.getByRole('radio', { name: 'BKP' }));
        expect(screen.getByText('Belum terisi: Isi paket.')).toBeInTheDocument();
        expect(saveButton()).toBeDisabled();
        pick('Isi paket', 'Kelengkapan');
        submit();
        await waitFor(() => expect(push).toHaveBeenCalled());
        expect(JSON.parse(fetchMock.mock.lastCall![1].body)).toMatchObject({
            returnItemId: 'i1', shipmentId: 's2', packageContent: 'ACCESSORY', checks: { physicalQuantity: 1 }, includedArrivalIds: [],
        });
    });

    it('"Isi semua normal" tidak mengarang qty paket susulan', () => {
        renderSusulan();
        fireEvent.click(screen.getByRole('button', { name: 'Isi semua normal' }));
        expect(screen.getByLabelText('Qty fisik')).toHaveValue(null);
        expect(answer('Kondisi barang')).toBe('Bagus');
    });

    it('storage yang sudah berisi RMA yang sama menahan Simpan dan menawarkan QC Ulang di tempat', async () => {
        HTMLDialogElement.prototype.showModal = function () { this.open = true; };
        HTMLDialogElement.prototype.close = function () { this.open = false; };
        renderSusulan();
        await fillAll();
        pick('Isi paket', 'Kelengkapan');
        fireEvent.click(screen.getByRole('radio', { name: 'Keep WH' }));
        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent('RMA1 sudah ada di Keep WH (rak KWH-01-01-01). Minta QC Ulang supaya disatukan.');
        expect(saveButton()).toBeDisabled();
        fireEvent.click(within(alert).getByRole('button', { name: 'Minta QC Ulang' }));
        expect((screen.getByLabelText(/Alasan/) as HTMLTextAreaElement).value).toBe(
            'Paket JNE2 (Kelengkapan, 1 qty) sudah datang. Satukan dengan barang yang sudah ada di Keep WH (rak KWH-01-01-01). Catatan QC: Charger saja.'
        );
        fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
        fireEvent.click(screen.getByRole('radio', { name: 'BKP' }));
        expect(screen.queryByRole('alert')).toBeNull();
        expect(saveButton()).toBeEnabled();
    });

    it('barang pertama yang belum di rak ditampilkan posisinya, tanpa tombol', () => {
        renderSusulan({ targets: [], claims: [{ ...claim, binCode: null, position: 'Menunggu Putaway' }] });
        fireEvent.click(screen.getByRole('radio', { name: 'Keep WH' }));
        expect(screen.getByRole('alert')).toHaveTextContent('posisinya sekarang: Menunggu Putaway');
        expect(screen.queryByRole('button', { name: 'Minta QC Ulang' })).toBeNull();
    });

    it('QC Ulang tetap bisa diminta walaupun storage-nya berbeda', () => {
        renderSusulan({ claims: [] });
        expect(screen.getByText(/Main: Keep WH \(rak KWH-01-01-01\), 2 qty/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Minta QC Ulang' })).toBeEnabled();
    });
});
