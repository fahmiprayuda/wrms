import React from 'react';
import Link from 'next/link';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { QcSettingsClientView } from '@/components/qc-settings/qc-settings-client-view';

export const metadata = {
  title: 'Konfigurasi Kategori & Action QC — WRMS',
  description: 'Pengaturan dinamis kategori hasil QC dan action tindak lanjut barang (Super Admin)',
};

export const dynamic = 'force-dynamic';

export default async function QcSettingsPage() {
  const session = await auth();

  if (session?.user?.role !== 'SUPER_ADMIN') {
    return (
      <div className="max-w-xl mx-auto mt-12 p-8 rounded-lg bg-white border border-rose-200 shadow-2xs text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-600">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-slate-900">Akses Terbatas (Super Admin Only)</h1>
          <p className="text-xs text-slate-500">
            Halaman konfigurasi Kategori &amp; Action QC hanya dapat diakses oleh role{' '}
            <span className="font-mono font-semibold text-slate-700">SUPER_ADMIN</span>.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0A66C2] text-white text-xs font-semibold hover:bg-[#084e96] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Dashboard</span>
        </Link>
      </div>
    );
  }

  const options = await prisma.qcConfigOption.findMany({
    orderBy: [{ optionType: 'asc' }, { sortOrder: 'asc' }, { label: 'asc' }],
  });

  return <QcSettingsClientView initialOptions={options as any} />;
}
