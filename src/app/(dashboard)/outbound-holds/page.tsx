import React from 'react';
import { OutboundHandoverService } from '@/services/outbound-handover-service';
import { OutboundHoldsClientView } from '@/components/outbound-holds/outbound-holds-client-view';

export const metadata = {
    title: 'Outbound Holds — WRMS',
    description: 'Monitoring barang yang di-HOLD karena tidak cocok dengan jadwal RL',
};

export const dynamic = 'force-dynamic';

export default async function OutboundHoldsPage() {
    const holds = await OutboundHandoverService.getOutboundHolds();

    return <OutboundHoldsClientView initialHolds={holds as any} />;
}
