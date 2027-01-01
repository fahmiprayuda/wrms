import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QcManifestReceiptPanel, type IncomingManifestShipment, type IncomingQcManifest } from '@/components/inspection/qc-manifest-receipt-panel';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/use-url-tab', async () => {
  const { useState } = await import('react');
  return { useUrlTab: (_: unknown, initial: string) => useState(initial) };
});

type Item = IncomingManifestShipment['returnOrder']['returnItems'][number];
const item = (id: string, quantity: number, arrivalId: string | null = null): Item => ({
  id, arrivalId, quantity, sku: 'SKU-1', productName: 'Kipas', pcsPerQty: null, physicalPcs: null, inspectionRecords: [],
});
const arrival = (id: string, shipmentType: string, shipmentSeq: number, returnItems: Item[], more: Partial<IncomingManifestShipment> = {}): IncomingManifestShipment => ({
  id, shipmentType, shipmentSeq, reQcSeq: 0, trackingNumber: `AWB-${id}`, courierName: 'JNE', koliCount: 1,
  returnOrder: { id: 'o1', rmaNumber: 'RMA1', trackingNumber: 'AWB-s1', courierName: 'JNE', koliCount: 1, returnItems },
  ...more,
});
const manifest = (shipment: IncomingManifestShipment, reQc = false): IncomingQcManifest => ({
  id: 'm1', reQc, manifestNumber: 'QC-MNF-1', totalKoli: 1, totalPackages: 1, createdAt: '2027-01-01T03:00:00Z',
  handedOverBy: { id: 'u1', name: 'Fahmi' }, receivedByQcId: 'u2', receivedByQcName: 'Dewi',
  completedAt: null, completedBy: null, notes: null, returnShipments: [shipment], returnOrders: [],
});
const qtyOf = (m: IncomingQcManifest) => {
  render(<QcManifestReceiptPanel manifests={[m]} currentUser={{ id: 'u2', role: 'QC_INSPECTOR' }} onValidated={vi.fn()} onMissingScan={vi.fn()} />);
  const row = screen.getByText('Kipas').closest('tr')!;
  const column = within(row.closest('table')!).getAllByRole('columnheader').findIndex((h) => h.textContent?.includes('Quantity'));
  return row.cells[column].textContent;
};

describe('Qty di panel terima QC (Issue #139)', () => {
  it('kedatangan pertama memakai qty barangnya', () => {
    expect(qtyOf(manifest(arrival('s1', 'MAIN', 1, [item('i1', 5)])))).toBe('5');
  });

  it('paket susulan yang belum dinilai tidak memakai qty barang pertama', () => {
    expect(qtyOf(manifest(arrival('s2', 'SUPPLEMENTARY', 2, [item('i1', 5)])))).toBe('—');
  });

  it('paket susulan yang sudah dinilai memakai qty barangnya sendiri', () => {
    expect(qtyOf(manifest(arrival('s2', 'SUPPLEMENTARY', 2, [item('i1', 5), item('i2', 2, 's2')])))).toBe('2');
  });

  it('QC ulang memakai qty barang yang diperiksa', () => {
    const round = arrival('r1', 'RE_QC', 2, [item('i2', 3, 's2')], { reQcSeq: 1, rlInstruction: { returnItemId: 'i2' } });
    expect(qtyOf(manifest(round, true))).toBe('3');
  });
});
