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
  ListTodo,
  ChartColumn,
} from 'lucide-react';
import { canOpenPage, pageName, type PagePath } from '@/lib/permissions';
import { TASK_POLL_MS } from '@/lib/tasks';
import type { UserRole } from '@/types/domain';

interface NavItem {
  href: PagePath;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

const navItems: NavItem[] = [
  { href: '/dashboard', icon: LayoutDashboard },
  { href: '/tasks', icon: ListTodo },
  { href: '/daily-report', icon: ChartColumn },
  { href: '/inbound', icon: ScanBarcode, badge: 'Live' },
  { href: '/inbound-register', icon: Table2 },
  { href: '/inspection', icon: ClipboardCheck },
  { href: '/qc-results', icon: FileCheck2 },
  { href: '/qc-handover', icon: Scale },
  { href: '/putaway', icon: Split },
  { href: '/packer', icon: PackageCheck },
  { href: '/outbound', icon: Truck },
  { href: '/outbound-register', icon: Table2 },
  { href: '/reverse-logistic', icon: CalendarClock },
  { href: '/sc-tickets', icon: ListChecks },
  { href: '/outbound-holds', icon: AlertTriangle },
  { href: '/manifests', icon: FileText },
  { href: '/storage', icon: Archive },
  { href: '/inventory', icon: Boxes },
  { href: '/master-data', icon: Database, badge: 'Admin' },
  { href: '/qc-settings', icon: SlidersHorizontal, badge: 'Admin' },
  { href: '/storage-config', icon: Warehouse, badge: 'Admin' },
  { href: '/reports', icon: ScrollText },
];

/** Banyaknya baris Task yang menunggu, diperbarui berkala dan setiap pindah halaman. */
function useTaskCount(pathname: string) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let latest = 0;
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      const request = ++latest;
      try {
        const res = await fetch('/api/tasks', { cache: 'no-store' });
        if (!res.ok) return;
        const { data } = await res.json();
        // Jawaban yang datang terlambat tidak menimpa yang lebih baru.
        if (request === latest) setCount(data.count);
      } catch {
        // Jaringan putus: angka terakhir tetap tampil sampai percobaan berikutnya.
      }
    };
    refresh();
    const timer = setInterval(refresh, TASK_POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      latest = -1;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [pathname]);

  return count;
}

export function Sidebar({ userRole }: { userRole?: UserRole }) {
  const pathname = usePathname();
  const [holdCount, setHoldCount] = useState<number | null>(null);
  const taskCount = useTaskCount(pathname);

  const seesHolds = canOpenPage(userRole, '/outbound-holds');

  useEffect(() => {
    if (!seesHolds) return;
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
  }, [pathname, seesHolds]);

  const counts: Partial<Record<PagePath, number | null>> = { '/tasks': taskCount, '/outbound-holds': holdCount };
  const visibleNavItems = navItems
    .filter((item) => canOpenPage(userRole, item.href))
    .map((item) => {
      const count = counts[item.href];
      return count ? { ...item, badge: String(count) } : item;
    });

  return (
    <aside className="w-64 bg-white border-r border-slate-200 flex flex-col justify-between shrink-0 h-screen sticky top-0 overflow-y-auto select-none shadow-xs">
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
                Reverse Logistics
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
                  <span>{pageName(item.href)}</span>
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


    </aside>
  );
}
