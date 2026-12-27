import React from 'react';
import { OutboundHandoverService } from '@/services/outbound-handover-service';
import { OutboundHoldsClientView } from '@/components/outbound-holds/outbound-holds-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
    title: 'Outbound Holds — WRMS',
    description: 'Monitoring barang yang di-HOLD karena tidak cocok dengan jadwal RL',
};

export const dynamic = 'force-dynamic';

async function OutboundHoldsPage() {
    const holds = await OutboundHandoverService.getOutboundHolds();

    return <OutboundHoldsClientView initialHolds={holds} />;
}

export default withPageAccess('/outbound-holds', OutboundHoldsPage);
