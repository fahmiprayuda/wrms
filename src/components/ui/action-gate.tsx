'use client';

import React, { createContext, useContext } from 'react';
import { canPerform, deniedMessage, type OperationalAction } from '@/lib/permissions';

const RoleContext = createContext<string | null>(null);

/** Peran user untuk semua halaman dashboard. Hanya mengatur tampilan; API tetap memeriksa sendiri. */
export function RoleProvider({ role, children }: { role: string | null; children: React.ReactNode }) {
  return <RoleContext.Provider value={role}>{children}</RoleContext.Provider>;
}

export const useCanPerform = (action: OperationalAction) => canPerform(useContext(RoleContext), action);

/** Keterangan siapa yang boleh, hanya untuk peran yang tidak berwenang. */
export function ActionNotice({ action }: { action: OperationalAction }) {
  if (useCanPerform(action)) return null;
  return (
    <p role="note" className="px-3 py-2 rounded-md text-xs border bg-amber-50 border-amber-200 text-amber-900">
      {deniedMessage(action)}
    </p>
  );
}
