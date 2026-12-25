'use client';

import { useEffect } from 'react';
import { PRESENCE_PING_MS } from '@/lib/presence';

/** Memberi tahu server bahwa user masih membuka aplikasi. */
export function PresencePing() {
  useEffect(() => {
    const ping = () => fetch('/api/presence', { method: 'POST' }).catch(() => {});
    ping();
    const timer = setInterval(ping, PRESENCE_PING_MS);
    return () => clearInterval(timer);
  }, []);
  return null;
}
