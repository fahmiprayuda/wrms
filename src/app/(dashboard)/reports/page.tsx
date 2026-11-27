import React from 'react';
import { prisma } from '@/lib/prisma';
import { ReportsClientView } from '@/components/reports/reports-client-view';

export const metadata = {
  title: 'Audit Trail Logs — WRMS',
  description: 'Catatan log aktivitas gudang retur yang tidak dapat diubah',
};

export default async function ReportsPage() {
  const logs = await prisma.auditLog.findMany({
    orderBy: { performedAt: 'desc' },
    take: 100,
    include: {
      performedBy: {
        select: {
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });

  return <ReportsClientView logs={logs as any} />;
}
