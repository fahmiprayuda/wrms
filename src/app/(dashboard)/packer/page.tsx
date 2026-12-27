import React from 'react';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { PackerService } from '@/services/packer-service';
import { OutboundHandoverService } from '@/services/outbound-handover-service';
import { PackerClientView } from '@/components/packer/packer-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
    title: 'Packer — WRMS',
    description: 'Serah terima barang ship-out: QC → Packer → Outbound',
};

export const dynamic = 'force-dynamic';

async function PackerPage() {
    const session = await auth();
    const currentUserId = await resolveAuthenticatedUserId(session);
    const canConfirmAny = session?.user?.role === 'SUPER_ADMIN';

    const [incomingManifests, readyToPack, packed, outboundStaff] = await Promise.all([
        PackerService.getIncomingPackerManifests(),
        PackerService.getReadyToPackQueue(),
        PackerService.getPackedQueue(),
        OutboundHandoverService.getOutboundStaff(),
    ]);

    return (
        <PackerClientView
            initialIncomingManifests={incomingManifests}
            currentUserId={currentUserId}
            canConfirmAny={canConfirmAny}
            initialReadyToPack={readyToPack}
            initialPacked={packed}
            outboundStaff={outboundStaff}
        />
    );
}

export default withPageAccess('/packer', PackerPage);
