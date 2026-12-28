import React from 'react';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { InspectionService } from '@/services/inspection-service';
import { InvestigationService } from '@/services/investigation-service';
import { InspectionClientView } from '@/components/inspection/inspection-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'QC Inspection & Grading — WRMS',
  description: 'Antrean pemeriksaan kualitas fisik barang retur di meja QC',
};

export const dynamic = 'force-dynamic';

async function InspectionPage() {
  const session = await auth();
  const [userId, orders, inboundManifests, reQcManifests, missingPackages] = await Promise.all([
    resolveAuthenticatedUserId(session),
    InspectionService.getInspectionQueue(),
    InspectionService.getIncomingQcManifests(),
    InspectionService.getIncomingReQcManifests(),
    InvestigationService.getMissingPackages(),
  ]);
  return (
    <InspectionClientView
      initialOrders={orders}
      initialManifests={[...inboundManifests, ...reQcManifests]}
      missingPackages={missingPackages}
      currentUser={{ id: userId ?? '', role: session?.user?.role ?? null }}
    />
  );
}

export default withPageAccess('/inspection', InspectionPage);
