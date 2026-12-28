'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useCanPerform } from '@/components/ui/action-gate';
import { BoxCell, type BoxOption } from '@/components/ui/box-cell';
import type { ScBox } from '@/lib/sc-box';

/** Kolom Box yang langsung tersimpan, untuk SC membetulkan tanda yang tidak sesuai fisiknya (Issue #123). */
export function ScBoxEditor({ itemId, rmaNumber, box, options, disabled = false }: {
  itemId: string;
  rmaNumber: string;
  box: ScBox | null;
  options: BoxOption[];
  disabled?: boolean;
}) {
  const router = useRouter();
  const canAct = useCanPerform('SC_BOX');
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function change(body: object) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/sc-box', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, returnItemId: itemId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal mengubah tanda box.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Terjadi kesalahan.');
    } finally {
      setSaving(false);
      startRefresh(() => router.refresh());
    }
  }

  return (
    <>
      <BoxCell
        box={box}
        rmaNumber={rmaNumber}
        options={options}
        disabled={!canAct || disabled || saving || refreshing}
        onJoin={(withItemId) => change({ action: 'JOIN', withItemId })}
        onLeave={() => change({ action: 'LEAVE' })}
      />
      {error && <p role="alert" className="mt-0.5 max-w-44 text-[11px] text-rose-700">{error}</p>}
    </>
  );
}
