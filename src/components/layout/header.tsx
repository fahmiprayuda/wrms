'use client';

import React from 'react';
import { signOut } from 'next-auth/react';
import { LogOut, Zap } from 'lucide-react';

interface HeaderProps {
  user?: {
    name?: string | null;
    email?: string | null;
    role?: string | null;
  };
}

export function Header({ user }: HeaderProps) {
  const roleDisplay = (role?: string | null) => {
    switch (role) {
      case 'SUPER_ADMIN':
        return { label: 'SUPER ADMIN', color: 'bg-purple-50 text-purple-700 border-purple-200' };
      case 'WAREHOUSE_LEAD':
        return { label: 'LEAD ARCHITECT', color: 'bg-blue-50 text-[#0A66C2] border-blue-200' };
      case 'QC_INSPECTOR':
        return { label: 'QC SPECIALIST', color: 'bg-amber-50 text-amber-800 border-amber-200' };
      case 'OPERATOR':
        return { label: 'INBOUND OP', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
      case 'REVERSE_LOGISTIC':
        return { label: 'REVERSE LOGISTIC', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
      default:
        return { label: role || 'USER', color: 'bg-slate-100 text-slate-700 border-slate-200' };
    }
  };

  const roleInfo = roleDisplay(user?.role);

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
