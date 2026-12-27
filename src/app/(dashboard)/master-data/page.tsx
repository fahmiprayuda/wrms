import React from 'react';
import { MasterDataClientView } from '@/components/master-data/master-data-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Master Data RMA — WRMS',
  description: 'Data referensi eksternal RMA & SKU (khusus Super Admin)',
};

async function MasterDataPage() {
  return <MasterDataClientView />;
}

export default withPageAccess('/master-data', MasterDataPage);
