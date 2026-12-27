import React from 'react';
import { StorageBinService } from '@/services/storage-bin-service';
import { StorageConfigClientView } from '@/components/storage-config/storage-config-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
    title: 'Storage Bin Management — WRMS',
    description: 'Pengelolaan bin storage gudang: kategori, koordinat Zona-Rak-Level, dan label rak (Super Admin)',
};

export const dynamic = 'force-dynamic';

async function StorageConfigPage() {
    const bins = await StorageBinService.getAllBins();

    return <StorageConfigClientView initialBins={bins} />;
}

export default withPageAccess('/storage-config', StorageConfigPage);
