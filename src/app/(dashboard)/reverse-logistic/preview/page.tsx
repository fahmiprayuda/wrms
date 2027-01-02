import React from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canManageInstruction } from '@/lib/rl-instruction';
import { TRANSIT_BIN_TYPES } from '@/lib/storage';
import { InstructionPreview } from '@/components/reverse-logistic/instruction-preview';
import { withPageAccess } from '@/components/ui/page-access';

export const metadata = {
  title: 'Preview Instruksi — WRMS',
  description: 'Periksa barang dan instruksinya sebelum tiket dibuat',
};

export const dynamic = 'force-dynamic';

async function InstructionPreviewPage() {
  const session = await auth();
  if (!canManageInstruction(session?.user?.role)) redirect('/reverse-logistic');
  const bins = await prisma.inventoryBin.findMany({
    where: { binType: { notIn: [...TRANSIT_BIN_TYPES] } },
    select: { code: true },
    orderBy: { code: 'asc' },
  });

  return (
    <div className="max-w-7xl mx-auto">
      <InstructionPreview bins={bins.map((b) => b.code)} />
    </div>
  );
}

export default withPageAccess('/reverse-logistic', InstructionPreviewPage);
