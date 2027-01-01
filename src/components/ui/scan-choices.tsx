'use client';

import React from 'react';
import { Button } from '@/components/ui/button';

/** Satu kode cocok dengan beberapa barang, jadi petugas memilih yang sedang dipegangnya (Issue #139). */
export function ScanChoices({ text, choices, onPick, onCancel }: {
  text: string;
  choices: { id: string; label: string }[];
  onPick: (id: string) => void;
  onCancel: () => void;
}) {
  return (
    <div role="alert" className="px-3 py-2 rounded-md border bg-blue-50 border-blue-200 text-xs text-blue-900 space-y-1.5">
      <p className="font-semibold">{text}</p>
      <div className="flex flex-wrap gap-1.5">
        {choices.map((c) => (
          <Button key={c.id} type="button" size="sm" variant="outline" onClick={() => onPick(c.id)}>{c.label}</Button>
        ))}
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Batal</Button>
      </div>
    </div>
  );
}
