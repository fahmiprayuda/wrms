'use client';

import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PrintLink } from './print-link';
import type { SuratJalanType } from '@/lib/surat-jalan';

export function SuratJalanDialog({
  type,
  manifest,
  onClose,
}: {
  type: SuratJalanType;
  manifest: { id: string; manifestNumber: string } | null;
  onClose: () => void;
}) {
  if (!manifest) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
      <div role="dialog" aria-label="Surat jalan terbit" className="bg-white rounded-lg border border-slate-200 shadow-2xl w-full max-w-sm p-5 space-y-3 text-xs">
        <p className="flex items-center gap-1.5 font-semibold text-slate-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          Surat jalan <span className="font-mono">{manifest.manifestNumber}</span> terbit
        </p>
        <div className="flex items-center justify-between">
          <PrintLink type={type} id={manifest.id} />
          <Button size="sm" variant="outline" onClick={onClose}>Tutup</Button>
        </div>
      </div>
    </div>
  );
}
