'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { clsx } from 'clsx';
import {
  LayoutDashboard,
  ScanBarcode,
  ClipboardCheck,
  Split,
  Boxes,
  Archive,
  ScrollText,
  Warehouse,
  FileText,
  Database,
  SlidersHorizontal,
  Scale,
  FileCheck2,
  PackageCheck,
  CalendarClock,
  AlertTriangle,
  Table2,
  Truck,
  ListChecks,
} from 'lucide-react';
import type { UserRole } from '@/types/domain';

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  roles?: UserRole[];
}

const navItems: NavItem[] = [
  { name: 'Dashboard Overview', href: '/dashboard', icon: LayoutDashboard },
  { name: 'Inbound & RMA Scan', href: '/inbound', icon: ScanBarcode, badge: 'Live' },
  { name: 'Register Inbound', href: '/inbound-register', icon: Table2 },
  { name: 'QC & Inspection', href: '/inspection', icon: ClipboardCheck },
  { name: 'QC Result', href: '/qc-results', icon: FileCheck2 },
  { name: 'QC Handover', href: '/qc-handover', icon: Scale },
  { name: 'Stock Control & Storage', href: '/disposition', icon: Split },
  { name: 'Packer', href: '/packer', icon: PackageCheck },
  { name: 'Outbound', href: '/outbound', icon: Truck },
  { name: 'Register Outbound', href: '/outbound-register', icon: Table2 },
  { name: 'Reverse Logistic', href: '/reverse-logistic', icon: CalendarClock },
  { name: 'Antrean Tiket SC', href: '/sc-tickets', icon: ListChecks },
  { name: 'Outbound Holds', href: '/outbound-holds', icon: AlertTriangle },
  { name: 'Manifest History', href: '/manifests', icon: FileText },
  { name: 'Storage', href: '/storage', icon: Archive },
  { name: 'Inventory Barang', href: '/inventory', icon: Boxes },
  { name: 'Master Data RMA', href: '/master-data', icon: Database, badge: 'Admin', roles: ['SUPER_ADMIN'] },
  { name: 'QC Configuration', href: '/qc-settings', icon: SlidersHorizontal, badge: 'Admin', roles: ['SUPER_ADMIN'] },
  { name: 'Storage Config', href: '/storage-config', icon: Warehouse, badge: 'Admin', roles: ['SUPER_ADMIN'] },
  { name: 'Audit Trail Logs', href: '/reports', icon: ScrollText },
];

export function Sidebar({ userRole }: { userRole?: UserRole }) {
  const pathname = usePathname();
  const [holdCount, setHoldCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/outbound-handover/holds')
      .then((res) => res.json())
      .then((json) => {
        if (!cancelled) setHoldCount(Array.isArray(json?.data) ? json.data.length : 0);
      })
      .catch(() => {
        if (!cancelled) setHoldCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  const visibleNavItems = navItems
    .filter((item) => !item.roles || (userRole && item.roles.includes(userRole)))
    .map((item) =>
      item.href === '/outbound-holds' && holdCount && holdCount > 0
        ? { ...item, badge: String(holdCount) }
        : item
    );

  return (
    <aside className="w-64 bg-white border-r border-slate-200 flex flex-col justify-between shrink-0 h-screen sticky top-0 select-none shadow-xs">
      <div>
        {/* Brand Header */}
        <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-[#0A66C2] flex items-center justify-center text-white font-bold shadow-xs">
              <Warehouse className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm tracking-tight text-slate-900">WRMS Hub</span>
                <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-blue-50 text-[#0A66C2] font-semibold border border-blue-200">
                  v1.0
                </span>
              </div>
              <p className="text-[10px] text-slate-500 font-medium">
                Blibli Reverse Logistics
              </p>
            </div>
          </Link>
        </div>

        {/* System Mode Indicator */}
        <div className="px-3.5 py-2 mx-3 mt-3 rounded bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <span className="text-[11px] font-medium text-slate-700">Database Connected</span>
          </div>
          <span className="text-[10px] font-mono text-slate-500 bg-white px-1.5 py-0.5 rounded border border-slate-200">
            BAY-01
          </span>
        </div>

        {/* Navigation List */}
        <nav className="p-3 space-y-0.5 mt-2">
          {visibleNavItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`));
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                className={clsx(
                  'flex items-center justify-between px-3 py-2 rounded-md text-xs font-medium transition-all group',
                  isActive
                    ? 'bg-[#EBF4FC] text-[#0A66C2] font-semibold border-l-3 border-[#0A66C2]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                )}
              >
                <div className="flex items-center gap-2.5">
                  <Icon
                    className={clsx(
                      'w-4 h-4 transition-colors',
                      isActive ? 'text-[#0A66C2]' : 'text-slate-400 group-hover:text-slate-600'
                    )}
                  />
                  <span>{item.name}</span>
                </div>
                {item.badge && (
                  <span
                    className={clsx(
                      'text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded',
                      item.href === '/outbound-holds'
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-blue-100 text-[#0A66C2]'
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Footer Info */}
      <div className="p-3 border-t border-slate-200">
        <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-500 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Fulfillment Hub</span>
            <span className="font-medium text-slate-900">Jakarta Timur</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Strategy</span>
            <span className="font-mono text-[#0A66C2] font-medium">1P / 3P / FBB</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
