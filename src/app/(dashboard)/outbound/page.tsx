import React from 'react';
import { OutboundHandoverService } from '@/services/outbound-handover-service';
import { CourierHandoverService } from '@/services/courier-handover-service';
import { OutboundClientView } from '@/components/outbound/outbound-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Outbound — WRMS',
  description: 'Konfirmasi terima dari Packer dan serah terima koli ke kurir',
};

export const dynamic = 'force-dynamic';

async function OutboundPage() {
  const [manifests, kolis] = await Promise.all([
    OutboundHandoverService.getUnconfirmedManifests(),
    CourierHandoverService.getOutboundKolis(),
  ]);

  return <OutboundClientView manifests={manifests} kolis={kolis} />;
}

export default withPageAccess('/outbound', OutboundPage);
