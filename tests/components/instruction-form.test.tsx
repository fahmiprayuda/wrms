import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { InstructionForm } from '@/components/reverse-logistic/instruction-form';
import type { InstructionItemRow } from '@/services/rl-instruction-service';

const box = { id: 'b1', rmaNumbers: ['RMA1', 'RMA2'] };
const item = (n: number, over: Partial<InstructionItemRow> = {}): InstructionItemRow => ({
  returnItemId: `i${n}`, rmaNumber: `RMA${n}`, origin: null, storage: null, trackingNumber: `AWB${n}`, sku: `SKU${n}`, productName: 'Kaos', quantity: 1,
  pcsPerQty: null, physicalPcs: null, location: 'NOM-01', receivedAt: null, activeTicket: '', ineligibleReason: null,
  reQcIneligibleReason: null, box: null, boxWaiting: [], ...over,
});
const open = (items: InstructionItemRow[]) =>
  render(<InstructionForm items={items} bins={[]} busy={false} onSubmit={vi.fn()} onRemove={vi.fn()} />);
const submit = (n: number) => screen.getByRole('button', { name: `Buat tiket untuk ${n} barang` });

describe('InstructionForm: satu box (Issue #123)', () => {
  const boxed = { box, boxWaiting: ['RMA1', 'RMA2'] };

  it('sebagian isi box ditahan dan diarahkan ke QC Ulang', () => {
    open([item(1, boxed)]);
    expect(screen.getByRole('alert')).toHaveTextContent('RMA1 satu box dengan RMA2');
    expect(screen.getByRole('alert')).toHaveTextContent('pilih QC Ulang untuk semuanya');
    expect(submit(1)).toBeDisabled();
  });

  it('box yang lengkap, atau yang sisanya sudah punya tiket, bisa dibuatkan instruksi', () => {
    const { unmount } = open([item(1, boxed), item(2, boxed)]);
    expect(submit(2)).toBeEnabled();
    unmount();
    open([item(1, { box, boxWaiting: ['RMA1'] })]);
    expect(submit(1)).toBeEnabled();
  });
});
