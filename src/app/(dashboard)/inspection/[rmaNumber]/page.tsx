import React from 'react';
import Link from 'next/link';
import { ArrowLeft, PackageX } from 'lucide-react';
import { PENDING_QC_HREF } from '@/constants/inspection';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canInspect, INSPECT_ROLE_MESSAGE } from '@/lib/qc-form';
import { InspectionService } from '@/services/inspection-service';
import { getQcEditLock } from '@/services/qc-result-service';
import { ItemCompletionForm } from '@/components/inspection/item-completion-form';
import { itemCompletionBlock } from '@/lib/item-completion';
import { isReQcRound, itemOfForm } from '@/lib/qc-form-name';
import { isArrivalInspected, isPackageMissing, missingReportBlock, packageCaseStatus } from '@/lib/investigation';
import { isMerged } from '@/lib/re-qc-coverage';
import { requestArrivalProblem } from '@/lib/re-qc-request';
import { RlInstructionService } from '@/services/rl-instruction-service';
import type { MissingReport } from '@/components/inspection/report-missing-button';
import { MasterDataService } from '@/services/master-data-service';
import { loadStorageClaims } from '@/services/same-storage-service';
import { InspectionFormClientView } from '@/components/inspection/inspection-form-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const dynamic = 'force-dynamic';

async function InspectionRmaPage({
  params,
  searchParams,
}: {
  params: Promise<{ rmaNumber: string }>;
  searchParams: Promise<{ shipmentId?: string; newForm?: string; itemId?: string; from?: string }>;
}) {
  const [{ rmaNumber }, { shipmentId, newForm, itemId, from }] = await Promise.all([params, searchParams]);
  const decodedRma = decodeURIComponent(rmaNumber);

  const [session, order, qcOptions] = await Promise.all([
    auth(),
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
          href={PENDING_QC_HREF}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0A66C2] text-white text-xs font-semibold hover:bg-[#084e96] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Antrean QC</span>
        </Link>
      </div>
    );
  }

  const userId = session?.user?.id ?? '';
  const returnHref = from === 'qc-results' ? `/qc-results?q=${encodeURIComponent(order.rmaNumber)}` : PENDING_QC_HREF;

  const records = order.returnItems.flatMap((i) => i.inspectionRecords);
  /** Paket yang belum dinilai bisa dilaporkan tidak ditemukan; yang sudah punya kasus menampilkan alasannya di form. */
  const reports: MissingReport[] = (order.shipments.length > 0 ? order.shipments : [null])
    .filter(
      (s) =>
        (isReQcRound(s) || (s?.qcReceivedAt ?? order.qcReceivedAt)) &&
        !isArrivalInspected(records, s) &&
        !isMerged(s) &&
        !(s && isPackageMissing(isReQcRound(s) ? { investigations: itemOfForm(order.returnItems, s)?.investigations } : s))
    )
    .map((s) => ({
      returnOrderId: order.id,
      shipmentId: s?.id ?? null,
      rmaNumber: order.rmaNumber,
      trackingNumber: s?.trackingNumber ?? order.trackingNumber,
      blockedReason: missingReportBlock({
        rmaNumber: order.rmaNumber,
        qcReceivedAt: s ? s.qcReceivedAt : order.qcReceivedAt,
        manifest: s?.qcHandoverManifest,
        inspected: false,
        reQc: isReQcRound(s),
      }),
    }));

  if (order.returnItems.length === 0) {
    const master = await MasterDataService.lookupByRma(order.rmaNumber);
    return (
      <ItemCompletionForm
        order={{ id: order.id, rmaNumber: order.rmaNumber, trackingNumber: order.trackingNumber }}
        prefill={
          master && master.returnItems.length > 0
            ? {
                tradeType: master.tradeType,
                items: master.returnItems.map(({ sku, productName, quantity, merchantName }) => ({
                  sku, productName, quantity, merchantName,
                })),
              }
            : null
        }
        blockedReason={itemCompletionBlock({
          ...order,
          itemCount: 0,
          masterSkuCount: master?.returnItems.length,
          packageCase: packageCaseStatus(null, order.shipments),
        })}
        report={reports.find((r) => r.shipmentId === shipmentId) ?? reports[0] ?? null}
        returnHref={returnHref}
        userId={userId}
      />
    );
  }

  // Edit dari QC Result menunjuk barang tertentu; form memakai barang pertama.
  const focused = order.returnItems.find((i) => i.id === itemId);
  if (focused) order.returnItems = [focused, ...order.returnItems.filter((i) => i !== focused)];
  const item = order.returnItems[0];
  const mayInspect = canInspect(session?.user?.role);
  const lockOf = (shipment: (typeof order.shipments)[number] | null) =>
    mayInspect ? getQcEditLock(shipment ? itemOfForm(order.returnItems, shipment) : item, order, shipment?.id) : INSPECT_ROLE_MESSAGE;
  const locks = Object.fromEntries([['', lockOf(null)], ...order.shipments.map((s) => [s.id, lockOf(s)])]);

  const [targets, claims] = await Promise.all([
    RlInstructionService.getReQcTargets(order.id),
    loadStorageClaims(prisma, [order.id]),
  ]);
  /** Barang lain yang bisa diminta turun, untuk tiap form yang masih bisa diisi. */
  const reQcTargets = Object.fromEntries(
    order.shipments
      .filter((s) => !locks[s.id] && !requestArrivalProblem(s))
      .map((s) => [s.id, targets.filter((t) => t.returnItemId !== itemOfForm(order.returnItems, s)?.id)])
  );

  const qcCategories = qcOptions.filter((o) => o.optionType === 'CATEGORY');
  const qcActions = qcOptions.filter((o) => o.optionType === 'ACTION');

  return (
    <InspectionFormClientView
      order={order}
      qcCategories={qcCategories}
      qcActions={qcActions}
      focusedShipmentId={shipmentId || null}
      forceNewForm={newForm === '1'}
      // QC ulang dinilai dari awal; tombol Edit di QC Result memperbaiki hasil yang ada.
      startBlank={newForm === '1' || (order.needsReQc && from !== 'qc-results')}
      locks={locks}
      reports={reports}
      reQcTargets={reQcTargets}
      storageClaims={claims.get(order.id) ?? []}
      returnHref={returnHref}
      userId={userId}
    />
  );
}

export default withPageAccess('/inspection', InspectionRmaPage);
