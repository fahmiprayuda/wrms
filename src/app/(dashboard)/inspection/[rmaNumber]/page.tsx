import React from 'react';
import Link from 'next/link';
import { ArrowLeft, PackageX } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { InspectionService } from '@/services/inspection-service';
import { InspectionFormClientView } from '@/components/inspection/inspection-form-client-view';

export const dynamic = 'force-dynamic';

export default async function InspectionRmaPage({
  params,
  searchParams,
}: {
  params: Promise<{ rmaNumber: string }>;
  searchParams: Promise<{ shipmentId?: string; newForm?: string }>;
}) {
  const [{ rmaNumber }, { shipmentId, newForm }] = await Promise.all([params, searchParams]);
  const decodedRma = decodeURIComponent(rmaNumber);

  const [order, qcOptions] = await Promise.all([
    InspectionService.getRmaDetail(decodedRma),
    prisma.qcConfigOption.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    }),
  ]);

  if (!order) {
    return (
      <div className="max-w-xl mx-auto mt-12 p-8 rounded-lg bg-white border border-slate-200 shadow-2xs text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
          <PackageX className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-slate-900">RMA Tidak Ditemukan</h1>
          <p className="text-xs text-slate-500">
            Kode RMA <span className="font-mono font-semibold text-slate-700">{decodedRma}</span> tidak ditemukan di antrean QC.
          </p>
        </div>
        <Link
          href="/inspection"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0A66C2] text-white text-xs font-semibold hover:bg-[#084e96] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Antrean QC</span>
        </Link>
      </div>
    );
  }

  const qcCategories = qcOptions.filter((o) => o.optionType === 'CATEGORY');
  const qcActions = qcOptions.filter((o) => o.optionType === 'ACTION');

  return (
    <InspectionFormClientView
      initialOrder={order as any}
      qcCategories={qcCategories as any}
      qcActions={qcActions as any}
      focusedShipmentId={shipmentId || null}
      forceNewForm={newForm === '1'}
    />
  );
}
