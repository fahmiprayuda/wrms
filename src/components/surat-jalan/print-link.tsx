import React from 'react';
import { Printer } from 'lucide-react';
import { suratJalanHref, type SuratJalanType } from '@/lib/surat-jalan';

export function PrintLink({ type, id, label = 'Cetak Surat Jalan' }: { type: SuratJalanType; id: string; label?: string }) {
  return (
    <a
      href={suratJalanHref(type, id)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 font-semibold text-[#0A66C2] underline underline-offset-2"
    >
      <Printer className="w-3.5 h-3.5" />
      {label}
    </a>
  );
}
