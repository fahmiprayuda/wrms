import React from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { Sidebar } from '@/components/layout/sidebar';
import { PresencePing } from '@/components/layout/presence-ping';
import { RoleProvider } from '@/components/ui/action-gate';
import { Header } from '@/components/layout/header';
import { PrintNotifications } from '@/components/layout/print-notifications';
import { canSeePrintNotifications } from '@/lib/print-notification';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  if (!session?.user) {
    redirect('/login');
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex">
      <PresencePing />
      {/* Sidebar Navigation */}
      <Sidebar userRole={session.user.role} />

      {/* Main Content Area */}
      {/* Ruang di bawah supaya kartu notifikasi yang dikecilkan tidak menutup akhir halaman. */}
      <div className="flex-1 flex flex-col min-w-0 has-data-print-card:pb-12">
        <Header user={session.user} />
        {/* overflow mematikan `position: sticky` di dalamnya, jadi dilepas untuk halaman yang punya panel sticky. */}
        <main className="flex-1 p-6 overflow-y-auto has-data-sticky-panel:overflow-visible">
          <RoleProvider role={session.user.role}>{children}</RoleProvider>
        </main>
        {canSeePrintNotifications(session.user.role) && <PrintNotifications userId={session.user.id} />}
      </div>
    </div>
  );
}
