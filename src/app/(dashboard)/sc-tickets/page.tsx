import React from 'react';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { getPresence } from '@/lib/presence';
import { prisma } from '@/lib/prisma';
import { canHandleInstruction } from '@/lib/rl-instruction';
import { PackerService } from '@/services/packer-service';
import { PutawayService } from '@/services/putaway-service';
import { RlInstructionService } from '@/services/rl-instruction-service';
import { StockControlService } from '@/services/stock-control-service';
import { ReQcPickingPanel } from '@/components/reverse-logistic/re-qc-picking-panel';
import { TicketTable } from '@/components/reverse-logistic/ticket-table';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Antrean Tiket SC — WRMS',
  description: 'Tiket dari Reverse Logistic dan QC yang harus dikerjakan Stock Control',
};

export const dynamic = 'force-dynamic';

async function ScTicketsPage() {
  const [session, tickets, staff, reQcTickets, officers] = await Promise.all([
    auth(),
    RlInstructionService.getScQueue(),
    PackerService.getPackerStaff(),
    RlInstructionService.getReQcTickets(),
    prisma.user.findMany({
      where: { role: 'QC_INSPECTOR', isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, lastSeenAt: true },
    }),
  ]);
  const [userId, awbPackages] = await Promise.all([
    resolveAuthenticatedUserId(session),
    PutawayService.getAwbPackages(reQcTickets.flatMap((t) => t.awbs)),
  ]);
  const pics = await StockControlService.getPicOptions(userId);
  const canAct = canHandleInstruction(session?.user?.role);

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Antrean Tiket SC</h1>
        <p className="text-xs text-slate-500 mt-1">Instruksi dari Reverse Logistic dan permintaan QC Ulang dari QC. Terima untuk dikerjakan, atau tolak dengan alasan.</p>
      </div>
      {canAct && (
        <ReQcPickingPanel
          tickets={reQcTickets}
          awbPackages={awbPackages}
          officers={officers.map((o) => ({ id: o.id, name: o.name, presence: getPresence(o.lastSeenAt).label }))}
          pics={pics}
          userId={userId ?? ''}
        />
      )}
      <TicketTable tickets={tickets} mode="sc" canAct={canAct} packers={staff} pics={pics} userId={userId ?? ''} />
    </div>
  );
}

export default withPageAccess('/sc-tickets', ScTicketsPage);
