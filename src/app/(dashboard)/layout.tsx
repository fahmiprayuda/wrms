import React from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { Sidebar } from '@/components/layout/sidebar';
import { PresencePing } from '@/components/layout/presence-ping';
import { Header } from '@/components/layout/header';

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
      <div className="flex-1 flex flex-col min-w-0">
        <Header user={session.user} />
        {/* overflow mematikan `position: sticky` di dalamnya, jadi dilepas untuk halaman yang punya panel sticky. */}
        <main className="flex-1 p-6 overflow-y-auto has-data-sticky-panel:overflow-visible">
          {children}
        </main>
      </div>
    </div>
  );
}
