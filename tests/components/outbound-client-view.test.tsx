import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OutboundClientView, type OutboundKoli, type PendingManifest } from '@/components/outbound/outbound-client-view';

const router = { refresh: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/components/ui/action-gate', () => ({ useCanPerform: () => true, ActionNotice: () => null }));
vi.mock('@/lib/use-url-tab', async () => {
  const { useState } = await import('react');
  return { useUrlTab: (_: string, __: string[], initial: string) => useState(initial) };
});

const koli = (code: string, rmas: [string, string | null][], over: Partial<OutboundKoli> = {}): OutboundKoli => ({
  code,
  weightKg: 2,
  blockReason: null,
  held: false,
  items: rmas.map(([rmaNumber, outboundAwb], i) => ({
    id: `${code}-${rmaNumber}`,
    rmaNumber,
    origin: null,
    boxOrder: `${i + 1}/${rmas.length}`,
    productName: `Produk ${rmaNumber}`,
    quantity: 1,
    pcsPerQty: null,
    physicalPcs: null,
    type: 'SEND_TO_MERCHANT',
    destinationName: 'Toko A',
    logisticsPartner: null,
    outboundAwb,
  })),
  ...over,
});
const kolis = [
  koli('PKG-A', [['RMA1', 'RMA1-291226'], ['RMA2', null]]),
  koli('PKG-B', [['RMA3', null], ['RMA4', null]], { blockReason: 'Masih HOLD: RMA4.', held: true }),
  koli('PKG-C', [['RMA5', null]]),
  koli('PKG-D', [['RMA5', null]]),
];
const view = (manifests: PendingManifest[] = [], list = kolis) => render(<OutboundClientView manifests={manifests} kolis={list} />);
const scan = (code: string) => {
  const input = screen.getByLabelText('Scan No RMA atau AWB');
  fireEvent.change(input, { target: { value: code } });
  fireEvent.submit(input.closest('form')!);
};
const boxA = () => screen.getByRole('checkbox', { name: 'Pilih Box RMA1, RMA2' });

afterEach(cleanup);

describe('Outbound tanpa nomor PKG (Issue #119)', () => {
  it.each(['RMA2', 'rma1-291226'])('scan %s memilih seluruh box', (code) => {
    view();
    scan(code);
    expect(boxA()).toBeChecked();
    expect(screen.getByText('1 koli dipilih')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('PKG');
  });

  it('nomor PKG lama dan scan kosong tidak memilih apa pun', () => {
    view();
    scan('  ');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    scan('PKG-A');
    expect(screen.getByRole('alert')).toHaveTextContent('tidak ada di box');
    expect(boxA()).not.toBeChecked();
  });

  it('box yang tertahan menyebut RMA penahannya dan tidak bisa dipilih', () => {
    view();
    expect(screen.getByText('Masih HOLD: RMA4.')).toBeInTheDocument();
    scan('RMA3');
    expect(screen.getByRole('alert')).toHaveTextContent('Box RMA3, RMA4: Masih HOLD: RMA4.');
    expect(screen.getByRole('checkbox', { name: 'Pilih Box RMA3, RMA4' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Lihat Outbound Holds' })).toBeInTheDocument();
  });

  it('RMA yang ada di dua box harus dipilih petugas', () => {
    view();
    scan('RMA5');
    expect(screen.getByRole('alert')).toHaveTextContent('ada di 2 box');
    for (const box of screen.getAllByRole('checkbox', { name: 'Pilih Box RMA5' })) expect(box).not.toBeChecked();
  });

  it('Konfirmasi Terima menampilkan urutan RMA dalam box', () => {
    const contents = ['RMA1', 'RMA2'].map((rmaNumber) => ({ returnOrder: { rmaNumber } }));
    const row = (rmaNumber: string) => ({
      id: rmaNumber,
      productName: 'Produk',
      quantity: 1,
      pcsPerQty: null,
      physicalPcs: null,
      packageContent: null,
      arrival: null,
      packageCode: 'PKG-A',
      returnOrder: { rmaNumber },
      koli: { weightKg: 1, items: contents },
    });
    view([{ id: 'm1', manifestNumber: 'OTB-1', receivedByOutboundName: 'Rudi', handedOverBy: { name: 'Joko' }, returnItems: [row('RMA2'), row('RMA1')] }]);
    expect(screen.getByRole('listitem')).toHaveTextContent(/1\/2 · RMA1.*2\/2 · RMA2/);
    expect(document.body.textContent).not.toContain('PKG');
  });
});
