'use client';

import React from 'react';
import { signOut } from 'next-auth/react';
import { CircleUser, LogOut, Warehouse } from 'lucide-react';

interface HeaderProps {
  user?: {
    name?: string | null;
    email?: string | null;
    role?: string | null;
  };
}

export function Header({ user }: HeaderProps) {
  return (
    <header className="h-16 border-b border-slate-200 bg-white px-6 flex items-center justify-between sticky top-0 z-30 shadow-2xs">
      <div className="flex items-center gap-2.5 text-sm">
        <span className="hidden lg:inline font-semibold text-slate-900">WRMS Control</span>
        <span className="hidden lg:inline text-slate-300">/</span>
        <span className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 whitespace-nowrap">
          <Warehouse aria-hidden className="w-4 h-4 text-[#0A66C2]" />
          Jakarta Reverse Hub
        </span>
      </div>

      <div className="flex items-center gap-2.5">
        <span className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 whitespace-nowrap">
          <CircleUser aria-hidden className="w-4 h-4 text-slate-600" />
          {user?.name || 'Fahmi Operator'}
        </span>
        <button
          onClick={async () => {
            await fetch('/api/presence', { method: 'DELETE' }).catch(() => {});
            await signOut({ callbackUrl: '/login' });
          }}
          title="Keluar (Sign Out)"
          aria-label="Keluar"
          className="p-1.5 rounded-md text-slate-600 hover:text-rose-600 hover:bg-slate-100 border border-slate-300 transition-colors"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
