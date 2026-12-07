import React from 'react';
import { PackerService } from '@/services/packer-service';
import { OutboundHandoverService } from '@/services/outbound-handover-service';
import { PackerClientView } from '@/components/packer/packer-client-view';

export const metadata = {
    title: 'Packer & Outbound — WRMS',
    description: 'Serah terima barang ship-out: Disposisi → Packer → Outbound',
};

export const dynamic = 'force-dynamic';

export default async function PackerPage() {
    const [pendingHandover, readyToPack, packed, packerStaff, outboundStaff] = await Promise.all([
        PackerService.getPendingPackingQueue(),
        PackerService.getReadyToPackQueue(),
        PackerService.getPackedQueue(),
        PackerService.getPackerStaff(),
        OutboundHandoverService.getOutboundStaff(),
    ]);

    return (
        <PackerClientView
            initialPendingHandover={pendingHandover as any}
            initialReadyToPack={readyToPack as any}
            initialPacked={packed as any}
            packerStaff={packerStaff as any}
            outboundStaff={outboundStaff as any}
        />
    );
}
