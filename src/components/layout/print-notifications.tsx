'use client';

import React, { useEffect, useState } from 'react';
import { ChevronDown, Printer } from 'lucide-react';
import { completedAtLabel, isCollapsed, PRINT_POLL_MS, type PendingPrint } from '@/lib/print-notification';
import { suratJalanHref } from '@/lib/surat-jalan';

const storageKey = (userId: string) => `wrms_print_card_v1:${userId}`;

function readCollapsed(userId: string): string[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

/** Fokus tetap di kolom scan saat kartu diklik, supaya Enter dari scanner tidak menekan tombolnya lagi. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** Pengingat surat jalan Inbound → QC yang belum dicetak, untuk semua Operator (Issue #103). */
export function PrintNotifications({ userId }: { userId: string }) {
  const [pending, setPending] = useState<PendingPrint[]>([]);
  const [collapsedIds, setCollapsedIds] = useState<string[]>([]);

  useEffect(() => {
    let latest = 0;
    let loaded = false;
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      const request = ++latest;
      try {
        const res = await fetch('/api/surat-jalan/prints', { cache: 'no-store' });
        if (!res.ok) return;
        const { data } = await res.json();
        // Jawaban yang datang terlambat tidak menimpa yang lebih baru.
        if (request !== latest) return;
        if (!loaded) setCollapsedIds(readCollapsed(userId));
        loaded = true;
        setPending(data);
      } catch {
        // Jaringan putus: daftar terakhir tetap tampil sampai percobaan berikutnya.
      }
    };
    refresh();
    const timer = setInterval(refresh, PRINT_POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      latest = -1;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [userId]);

  const saveCollapsed = (ids: string[]) => {
    setCollapsedIds(ids);
    try {
      window.localStorage.setItem(storageKey(userId), JSON.stringify(ids));
    } catch {
      // Penyimpanan diblokir: kartu terbuka lagi setelah halaman dimuat ulang.
    }
  };

  const title = `${pending.length} surat jalan belum dicetak`;

  return (
    // Di bawah z-50 milik pop-up.
    <div aria-live="polite" data-print-card={pending.length > 0 ? '' : undefined} className="fixed bottom-4 right-4 z-40 print:hidden">
      {pending.length === 0 ? null : isCollapsed(pending, collapsedIds) ? (
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => saveCollapsed([])}
          aria-expanded={false}
          className="flex items-center gap-2 rounded-full bg-[#0A66C2] px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
        >
          <Printer aria-hidden className="w-4 h-4" />
          {title}
        </button>
      ) : (
        <section aria-label="Surat jalan belum dicetak" className="w-80 rounded-lg border border-slate-300 bg-white text-xs shadow-xl overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3.5 py-2.5">
            <h2 className="font-bold text-slate-900">{title}</h2>
            <button
              type="button"
              onMouseDown={keepFocus}
              onClick={() => saveCollapsed(pending.map((p) => p.id))}
              aria-expanded
              aria-label="Kecilkan"
              title="Kecilkan"
              className="rounded p-1 text-slate-600 hover:bg-amber-100"
            >
              <ChevronDown aria-hidden className="w-4 h-4" />
            </button>
          </div>
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {pending.map((p) => (
              <li key={p.id} className="space-y-1 px-3.5 py-3 text-slate-700">
                <p>
                  <span className="font-mono font-bold text-slate-900">{p.manifestNumber}</span> · {p.packages} paket
                  {p.rejected > 0 && `, ${p.rejected} ditolak`}
                </p>
                <p>
                  Diserahkan {p.handedOverByName}, diterima {p.receivedByName} {completedAtLabel(p.completedAt)}
                </p>
                <a
                  href={suratJalanHref('inbound-qc', p.id)}
                  target="_blank"
                  rel="noreferrer"
                  onMouseDown={keepFocus}
                  onClick={(e) => e.currentTarget.blur()}
                  className="inline-flex items-center gap-1 font-semibold text-[#0A66C2] underline underline-offset-2"
                >
                  <Printer aria-hidden className="w-3.5 h-3.5" />
                  Cetak Surat Jalan
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
