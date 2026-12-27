import React from 'react';
import { prisma } from '@/lib/prisma';
import { QcSettingsClientView } from '@/components/qc-settings/qc-settings-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Konfigurasi Storage QC — WRMS',
  description: 'Pengaturan storage yang bisa dipilih QC (Super Admin)',
};

export const dynamic = 'force-dynamic';

async function QcSettingsPage() {
  const options = await prisma.qcConfigOption.findMany({
    where: { optionType: 'CATEGORY' },
    orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
  });

  return <QcSettingsClientView initialOptions={options} />;
}

export default withPageAccess('/qc-settings', QcSettingsPage);
