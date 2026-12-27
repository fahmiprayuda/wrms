import React from 'react';
import { SuratJalanService } from '@/services/surat-jalan-service';
import { ManifestsClientView } from '@/components/manifests/manifests-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'History Manifest Serah Terima — WRMS',
  description: 'Arsip surat jalan & bukti manifest serah terima antar checkpoint gudang',
};

export const dynamic = 'force-dynamic';

async function ManifestsPage() {
  return <ManifestsClientView entries={await SuratJalanService.history()} />;
}

export default withPageAccess('/manifests', ManifestsPage);
