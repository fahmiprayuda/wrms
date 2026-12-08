import React from 'react';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { PackerService } from '@/services/packer-service';
import { OutboundHandoverService } from '@/services/outbound-handover-service';
import { PackerClientView } from '@/components/packer/packer-client-view';

export const metadata = {
    title: 'Packer & Outbound — WRMS',
    description: 'Serah terima barang ship-out: QC → Packer → Outbound',
};

export const dynamic = 'force-dynamic';

export default async function PackerPage() {
    const session = await auth();
    const currentUserId = await resolveAuthenticatedUserId(session);
    const canConfirmAny = session?.user?.role === 'SUPER_ADMIN';

    const [pendingHandover, incomingManifests, readyToPack, packed, packerStaff, outboundStaff] = await Promise.all([
        PackerService.getPendingPackingQueue(),
        PackerService.getIncomingPackerManifests(),
        PackerService.getReadyToPackQueue(),
        PackerService.getPackedQueue(),
        PackerService.getPackerStaff(),
        OutboundHandoverService.getOutboundStaff(),
    ]);

    return (
        <PackerClientView
            initialPendingHandover={pendingHandover as any}
            initialIncomingManifests={incomingManifests as any}
            currentUserId={currentUserId}
            canConfirmAny={canConfirmAny}
            initialReadyToPack={readyToPack as any}
            initialPacked={packed as any}
            packerStaff={packerStaff as any}
            outboundStaff={outboundStaff as any}
        />
    );
}
