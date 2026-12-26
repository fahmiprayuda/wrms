'use client';

import { useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * Tab yang disimpan di URL, supaya back, reload, dan link langsung membuka tab yang sama (Issue #87).
 * `param` harus unik di satu halaman. Nilai yang tidak dikenal memakai `fallback`.
 */
export function useUrlTab<T extends string>(param: string, values: readonly T[], fallback: T) {
  const pathname = usePathname();
  const raw = useSearchParams().get(param);
  const parse = (value: string | null) => values.find((v) => v === value);
  const [state, setState] = useState(() => {
    // Tab yang dipilih di halaman ini hanya ada di window.location, tidak di useSearchParams (lihat effect di bawah).
    // Saat navigasi, window.location masih berisi halaman sebelumnya, jadi pathname dicek dulu.
    const onPage = typeof window !== 'undefined' && window.location.pathname === pathname;
    const tab = parse(onPage ? new URLSearchParams(window.location.search).get(param) : raw);
    return { raw, tab: tab ?? fallback, inUrl: Boolean(tab) };
  });
  if (state.raw !== raw) {
    const tab = parse(raw);
    setState(tab ? { raw, tab, inUrl: true } : { ...state, raw });
  }

  // Tanpa dependency: router.refresh() menulis ulang URL tanpa tab pilihan petugas, jadi dicek tiap render.
  useEffect(() => {
    if (!state.inUrl || window.location.pathname !== pathname) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get(param) === state.tab) return;
    params.set(param, state.tab);
    // history.state diteruskan supaya router Next.js tidak ikut memproses. Kalau `null`, router.refresh() yang
    // sedang berjalan dibatalkan dan data barunya tidak tampil.
    window.history.replaceState(window.history.state, '', `?${params}`);
  });

  const setTab = (tab: T) => setState((prev) => ({ ...prev, tab, inUrl: true }));
  return [state.tab, setTab] as const;
}
