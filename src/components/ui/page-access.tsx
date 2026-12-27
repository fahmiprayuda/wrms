/** Pemeriksaan peran untuk halaman dashboard (Issue #111). Hanya untuk server. */
import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { auth } from '@/lib/auth';
import { canOpenPage, pageDeniedMessage, type PagePath } from '@/lib/permissions';

/**
 * Bungkus halaman supaya peran yang tidak berwenang ditolak sebelum datanya diambil. Tidak ditaruh di layout,
 * karena Next.js tetap menjalankan halaman dan mengirim isinya ke browser walaupun layout tidak menampilkannya.
 */
export function withPageAccess<P extends object>(
  path: PagePath,
  Page: (props: P) => React.ReactNode | Promise<React.ReactNode>
) {
  return async function PageWithAccess(props: P) {
    const session = await auth();
    if (!session?.user) redirect('/login');
    return canOpenPage(session.user.role, path) ? Page(props) : <PageDenied path={path} />;
  };
}

function PageDenied({ path }: { path: PagePath }) {
  return (
    <div className="max-w-xl mx-auto mt-12 p-8 rounded-lg bg-white border border-rose-200 shadow-2xs text-center space-y-4">
      <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-600">
        <ShieldAlert className="w-6 h-6" />
      </div>
      <div className="space-y-1">
        <h1 className="text-lg font-bold text-slate-900">Akses Terbatas</h1>
        <p className="text-xs text-slate-600">{pageDeniedMessage(path)}</p>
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
