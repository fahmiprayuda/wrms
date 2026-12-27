'use client';

import React, { createContext, useContext } from 'react';
import Link from 'next/link';
import { canOpenPage, canPerform, deniedMessage, type OperationalAction } from '@/lib/permissions';

const RoleContext = createContext<string | null>(null);

/** Peran user untuk semua halaman dashboard. Hanya mengatur tampilan; API tetap memeriksa sendiri. */
export function RoleProvider({ role, children }: { role: string | null; children: React.ReactNode }) {
  return <RoleContext.Provider value={role}>{children}</RoleContext.Provider>;
}

export const useCanPerform = (action: OperationalAction) => canPerform(useContext(RoleContext), action);

export const useCanOpenPage = (href: string) => canOpenPage(useContext(RoleContext), href);

/**
 * Tautan ke halaman lain yang menjadi teks biasa bila perannya tidak boleh membukanya.
 * `plainClassName` untuk isi berbentuk kartu, yang kotaknya tetap harus tampil.
 */
export function PageLink({ href, className, plainClassName, children }: {
  href: string;
  className: string;
  plainClassName?: string;
  children: React.ReactNode;
}) {
  if (useCanOpenPage(href)) return <Link href={href} className={className}>{children}</Link>;
  return plainClassName ? <div className={plainClassName}>{children}</div> : <>{children}</>;
}

/** Keterangan siapa yang boleh, hanya untuk peran yang tidak berwenang. */
export function ActionNotice({ action }: { action: OperationalAction }) {
  if (useCanPerform(action)) return null;
  return (
    <p role="note" className="px-3 py-2 rounded-md text-xs border bg-amber-50 border-amber-200 text-amber-900">
      {deniedMessage(action)}
    </p>
  );
}
