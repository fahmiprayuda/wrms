import React from 'react';
import { auth } from '@/lib/auth';
import { canHandleInstruction } from '@/lib/rl-instruction';
import { PackerService } from '@/services/packer-service';
import { RlInstructionService } from '@/services/rl-instruction-service';
import { TicketTable } from '@/components/reverse-logistic/ticket-table';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Antrean Tiket SC — WRMS',
  description: 'Tiket instruksi Reverse Logistic yang harus dikerjakan Stock Control',
};

export const dynamic = 'force-dynamic';

async function ScTicketsPage() {
  const [session, tickets, staff] = await Promise.all([
    auth(),
    RlInstructionService.getScQueue(),
    PackerService.getPackerStaff(),
  ]);

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="p-5 rounded-lg bg-white border border-slate-200 shadow-2xs">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Antrean Tiket SC</h1>
        <p className="text-xs text-slate-500 mt-1">Instruksi dari tim Reverse Logistic. Terima untuk dikerjakan, atau tolak dengan alasan.</p>
      </div>
      <TicketTable tickets={tickets} mode="sc" canAct={canHandleInstruction(session?.user?.role)} packers={staff} />
    </div>
  );
}

export default withPageAccess('/sc-tickets', ScTicketsPage);
