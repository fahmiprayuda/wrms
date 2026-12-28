import React from 'react';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canManageInstruction } from '@/lib/rl-instruction';
import { RlInstructionService } from '@/services/rl-instruction-service';
import { ReverseLogisticClientView } from '@/components/reverse-logistic/reverse-logistic-client-view';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Reverse Logistic — WRMS',
  description: 'Instruksi tim Reverse Logistic untuk barang di gudang return',
};

export const dynamic = 'force-dynamic';

async function ReverseLogisticPage() {
  const [session, waiting, graded, tickets, bins] = await Promise.all([
    auth(),
    RlInstructionService.getWaitingItems(),
    RlInstructionService.getWaitingItems({ gradedOnly: true }),
    RlInstructionService.getTickets(),
    prisma.inventoryBin.findMany({ select: { code: true }, orderBy: { code: 'asc' } }),
  ]);

  return (
    <ReverseLogisticClientView
      waiting={{ ALL: waiting, GRADED: graded }}
      tickets={tickets}
      bins={bins.map((b) => b.code)}
      canManage={canManageInstruction(session?.user?.role)}
    />
  );
}

export default withPageAccess('/reverse-logistic', ReverseLogisticPage);
