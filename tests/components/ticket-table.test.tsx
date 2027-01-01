import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TicketTable, type TicketRow } from '@/components/reverse-logistic/ticket-table';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const ticket = (id: string, type: TicketRow['type'], over: Partial<TicketRow> = {}): TicketRow => ({
  id, ticketNumber: `TKT-${id}`, type, status: 'IN_PROGRESS', destinationName: null, scheduledDate: null, reason: null, rejectReason: null,
  logisticsPartner: null, outboundAwb: null, createdAt: '2026-12-29T03:00:00Z', sentToQcAt: null, inStorage: true, box: null, boxProblem: null,
  reQcSentManifestId: null, reQcReturnManifestId: null, destinationBin: null, createdBy: { name: 'Rani' }, handledBy: null,
  returnItem: {
    sku: 'SKU1', productName: 'Kaos', quantity: 1, pcsPerQty: null, physicalPcs: null,
    packageContent: null, arrival: null, currentBin: { code: 'NOM-01', binType: 'NOT_MATCH' }, returnOrder: { rmaNumber: `RMA-${id}` },
  },
  ...over,
});
const pics = [{ id: 'u1', name: 'Budi' }, { id: 'u2', name: 'Sari' }];
const open = (type: TicketRow['type'], mode: 'sc' | 'rl' = 'sc') =>
  render(<TicketTable tickets={[ticket('t1', type)]} mode={mode} canAct packers={[{ id: 'p1', name: 'Tono' }]} pics={pics} userId="u1" />);
const picSelect = () => screen.getByLabelText('PIC serah ke Packer / pindah bin');
const fetchMock = vi.fn();
const sent = async () => {
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  return JSON.parse(fetchMock.mock.lastCall![1].body);
};

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ message: 'Selesai.', data: { id: 'm1' } }) });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TicketTable: PIC (Issue #121)', () => {
  it('PIC pilihan ikut terkirim saat menyerahkan ke Packer', async () => {
    open('SEND_TO_MERCHANT');
    expect(picSelect()).toHaveValue('u1');
    fireEvent.change(picSelect(), { target: { value: 'u2' } });
    fireEvent.click(screen.getByLabelText('Serahkan ke Packer'));
    fireEvent.change(screen.getByLabelText('Petugas Packer'), { target: { value: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Serahkan ke Packer' }));
    expect(await sent()).toEqual({ ticketIds: ['t1'], packerId: 'p1', picId: 'u2' });
  });

  it('relokasi memakai PIC yang sama', async () => {
    vi.stubGlobal('prompt', () => 'KWH-01');
    open('RELOCATION');
    fireEvent.click(screen.getByRole('button', { name: 'Pindahkan' }));
    expect(await sent()).toEqual({ action: 'RELOCATE', binCode: 'KWH-01', picId: 'u1' });
  });

  it('tidak tampil di halaman Reverse Logistic', () => {
    open('RELOCATION', 'rl');
    expect(screen.queryByLabelText('PIC serah ke Packer / pindah bin')).toBeNull();
  });
});

describe('TicketTable: satu box (Issue #123)', () => {
  const box = { id: 'b1', rmaNumbers: ['RMA-t1', 'RMA-t2'] };
  const show = (over: Partial<TicketRow>) =>
    render(
      <TicketTable
        tickets={[ticket('t1', 'SEND_TO_MERCHANT', over), ticket('t2', 'SEND_TO_MERCHANT', over), ticket('t3', 'SEND_TO_MERCHANT')]}
        mode="sc"
        canAct
        packers={[]}
      />
    );
  const checks = () => screen.getAllByLabelText('Serahkan ke Packer') as HTMLInputElement[];

  it('centang satu tiket memilih dan melepas seluruh box', () => {
    show({ box });
    fireEvent.click(checks()[1]);
    expect(checks().map((c) => c.checked)).toEqual([true, true, false]);
    fireEvent.click(checks()[0]);
    expect(checks().map((c) => c.checked)).toEqual([false, false, false]);
  });

  it('box yang instruksinya belum lengkap tidak bisa dikerjakan dan alasannya tampil', () => {
    show({ box, boxProblem: 'RMA-t9 belum punya instruksi.' });
    expect(checks()).toHaveLength(1);
    expect(screen.getAllByText('RMA-t9 belum punya instruksi.')).toHaveLength(2);
    expect(screen.queryByText('Barangnya belum ada di rak')).toBeNull();
  });
});
