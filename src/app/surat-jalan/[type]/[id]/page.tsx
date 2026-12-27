/** Halaman cetak, sengaja di luar layout dashboard supaya tidak ikut mencetak sidebar. */
import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { isSuratJalanType } from '@/lib/surat-jalan';
import { SuratJalanService } from '@/services/surat-jalan-service';
import { SuratJalanSheet } from '@/components/surat-jalan/surat-jalan-sheet';

export const metadata = { title: 'Surat Jalan — WRMS' };
export const dynamic = 'force-dynamic';

export default async function SuratJalanPage({ params }: { params: Promise<{ type: string; id: string }> }) {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const { type, id } = await params;
  if (!isSuratJalanType(type)) notFound();
  const doc = await SuratJalanService.get(type, id);
  if (!doc) {
    const pending = await SuratJalanService.getPending(type, id);
    if (!pending) notFound();
    return (
      <main className="max-w-md mx-auto mt-24 px-6 text-center space-y-2">
        <h1 className="text-base font-bold text-slate-900 font-mono">{pending.number}</h1>
        <p className="text-sm text-slate-600">{pending.message}</p>
      </main>
    );
  }

  return <SuratJalanSheet doc={doc} recordPrintId={type === 'inbound-qc' ? id : undefined} />;
}
