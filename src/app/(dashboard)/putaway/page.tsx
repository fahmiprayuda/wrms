import React from 'react';
import Link from 'next/link';
import { ArrowRight, PackageCheck } from 'lucide-react';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { prisma } from '@/lib/prisma';
import { PutawayService } from '@/services/putaway-service';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';
import { PutawayPanel } from '@/components/putaway/putaway-panel';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Putaway — WRMS',
  description: 'Penempatan barang dari Stock Control ke rak dengan scan',
};

export const dynamic = 'force-dynamic';

function Counter({ label, value, valueClass }: { label: string; value: number; valueClass: string }) {
  return (
    <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
      <span className="text-[10px] font-medium text-slate-600 block uppercase tracking-wider">{label}</span>
      <span className={`text-base font-bold font-mono ${valueClass}`}>
        {value} <span className="text-xs text-slate-600 font-normal">barang</span>
      </span>
    </div>
  );
}

async function PutawayPage() {
  const [session, items, bins, checklists, storedToday] = await Promise.all([
    auth(),
    PutawayService.getQueue(),
    prisma.inventoryBin.findMany({
      orderBy: { code: 'asc' },
      select: { id: true, code: true, label: true, binType: true },
    }),
    WarehouseHandoverService.getPendingChecklists(),
    PutawayService.countStoredToday(),
  ]);
  const [userId, awbPackages] = await Promise.all([
    resolveAuthenticatedUserId(session),
    PutawayService.getAwbPackages(items.flatMap((i) => i.awbs)),
  ]);

  return (
    <div className="p-6 space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Putaway</h1>
          <p className="text-xs text-slate-600 mt-1">
            Scan barang dan rak, urutannya bebas. Barang baru tercatat di rak setelah disimpan.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Counter label="Menunggu Putaway" value={items.length} valueClass="text-amber-700" />
          <Counter label="Disimpan Hari Ini" value={storedToday} valueClass="text-emerald-700" />
        </div>
      </div>

      {checklists.length > 0 && (
        <div className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-900">
            <PackageCheck className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong>{checklists.length} manifest QC</strong> menunggu checklist Stock Control sebelum barangnya bisa
              di-putaway.
            </span>
          </div>
          <Link
            href="/qc-handover?lane=SC&sc=VALIDATE"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0A66C2] text-white font-semibold hover:bg-[#084e96] transition-colors"
          >
            Buka Checklist SC
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      <PutawayPanel items={items} bins={bins} awbPackages={awbPackages} userId={userId ?? ''} />
    </div>
  );
}

export default withPageAccess('/putaway', PutawayPage);
