import React from 'react';
import { RlExecutionService } from '@/services/rl-execution-service';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';
import { PackerService } from '@/services/packer-service';
import { InvestigationService } from '@/services/investigation-service';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { canReceiveForSc } from '@/lib/sc-checklist';
import { QcHandoverLanes } from '@/components/warehouse-handover/qc-handover-lanes';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'QC Handover — WRMS',
  description:
    'Serah terima barang selesai QC: jalur Stock Control (non-ship-out) dan jalur Packer (ship-out)',
};

export const dynamic = 'force-dynamic';

async function QcHandoverPage() {
  const [
    readyOrders,
    manifests,
    staff,
    checklists,
    discrepancies,
    packerPending,
    packerStaff,
    packerManifests,
    investigations,
    session,
    reQcTickets,
  ] = await Promise.all([
    WarehouseHandoverService.getReadyForScHandover(),
    WarehouseHandoverService.getWarehouseManifests(),
    WarehouseHandoverService.getWarehouseStaff(),
    WarehouseHandoverService.getPendingChecklists(),
    WarehouseHandoverService.getScDiscrepancies(),
    PackerService.getPendingPackingQueue(),
    PackerService.getPackerStaff(),
    PackerService.getPackerManifestsForQc(),
    InvestigationService.getInvestigations(),
    auth(),
    RlExecutionService.getReQcAwaitingReturn(),
  ]);

  const currentUserId = await resolveAuthenticatedUserId(session);

  return (
    <QcHandoverLanes
      stockControl={{
        readyOrders,
        manifests,
        receivers: staff.filter((u) => canReceiveForSc(u, currentUserId)).map(({ id, name }) => ({ id, name })),
        checklists,
        discrepancies,
        currentUserId,
      }}
      staff={staff}
      packerPendingItems={packerPending}
      packerStaff={packerStaff}
      packerWaitingManifests={packerManifests.waiting}
      packerHistoryManifests={packerManifests.history}
      investigationsActive={investigations.active}
      investigationsClosed={investigations.closed}
      currentRole={session?.user?.role ?? null}
      reQcTickets={reQcTickets}
    />
  );
}

export default withPageAccess('/qc-handover', QcHandoverPage);
