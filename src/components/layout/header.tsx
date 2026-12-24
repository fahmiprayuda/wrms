'use client';

import React from 'react';
import { signOut } from 'next-auth/react';
import { LogOut } from 'lucide-react';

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
      {/* Left breadcrumb info */}
      <div className="flex items-center gap-2.5 text-xs">
        <span className="font-semibold text-slate-900">WRMS Control</span>
        <span className="text-slate-300">/</span>
        <span className="text-slate-500">Jakarta Reverse Hub</span>
      </div>

      {/* Right User & Controls */}
      <div className="flex items-center gap-4">
        {/* User Badge */}
        <div className="flex items-center gap-3 pl-3 border-l border-slate-200">
          <div className="text-right">
            <div className="text-xs font-semibold text-slate-900">{user?.name || 'Fahmi Operator'}</div>
          </div>

          {/* Logout Button */}
          <button
            onClick={() => signOut({ callbackUrl: '/login' })}
            title="Keluar (Sign Out)"
            className="p-1.5 rounded text-slate-500 hover:text-rose-600 hover:bg-slate-100 border border-slate-200 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
