'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Isi halaman yang sudah pernah tampil sejak browser memuat aplikasi. */
const shown = new Set<string>();

interface AutoRefreshProps {
  everyMs?: number;
  /**
   * Waktu server menyusun halaman. Tombol back menampilkan lagi isi lama dari cache browser; dengan ini isi
   * seperti itu langsung dimuat ulang, tidak menunggu giliran berikutnya.
   */
  renderedAt?: string;
}

/** Memuat ulang data halaman secara berkala selama halamannya terlihat. */
export function AutoRefresh({ everyMs = 60_000, renderedAt }: AutoRefreshProps) {
  const router = useRouter();

  useEffect(() => {
    if (!renderedAt) return;
    if (shown.has(renderedAt)) router.refresh();
    shown.add(renderedAt);
  }, [router, renderedAt]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    const timer = setInterval(refresh, everyMs);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router, everyMs]);
  return null;
}
