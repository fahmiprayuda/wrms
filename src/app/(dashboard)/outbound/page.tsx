import React from 'react';
import { OutboundHandoverService } from '@/services/outbound-handover-service';
import { CourierHandoverService } from '@/services/courier-handover-service';
import { OutboundClientView } from '@/components/outbound/outbound-client-view';

export const metadata = {
  title: 'Outbound — WRMS',
  description: 'Konfirmasi terima dari Packer dan serah terima koli ke kurir',
};

export const dynamic = 'force-dynamic';

export default async function OutboundPage() {
  const [manifests, kolis] = await Promise.all([
    OutboundHandoverService.getUnconfirmedManifests(),
    CourierHandoverService.getOutboundKolis(),
  ]);

  return <OutboundClientView manifests={manifests} kolis={kolis} />;
}
