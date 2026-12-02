import React from 'react';
import { prisma } from '@/lib/prisma';
import { QcResultsClientView } from '@/components/inspection/qc-results-client-view';

export const metadata = {
  title: 'QC Result — WRMS',
  description: 'Daftar hasil pemeriksaan QC barang retur & cetak label/form hasil QC',
};

export const dynamic = 'force-dynamic';

export default async function QcResultsPage() {
  const [records, qcOptions] = await Promise.all([
    prisma.inspectionRecord.findMany({
      orderBy: { inspectedAt: 'desc' },
      take: 200,
      include: {
        inspector: {
          select: { id: true, name: true, email: true },
        },
        shipment: {
          select: {
            id: true,
            shipmentSeq: true,
            shipmentType: true,
            trackingNumber: true,
            courierName: true,
          },
        },
        returnItem: {
          include: {
            returnOrder: {
              select: {
                id: true,
                rmaNumber: true,
                orderItemId: true,
                trackingNumber: true,
                courierName: true,
                tradeType: true,
                status: true,
                notes: true,
              },
            },
          },
        },
      },
    }),
    prisma.qcConfigOption.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    }),
  ]);

  const categories = qcOptions.filter((o) => o.optionType === 'CATEGORY');
  const actions = qcOptions.filter((o) => o.optionType === 'ACTION');

  return (
    <QcResultsClientView
      initialRecords={records as any}
      categories={categories as any}
      actions={actions as any}
    />
  );
}
