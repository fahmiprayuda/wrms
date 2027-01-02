'use client';

import React, { createContext, startTransition, useContext, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { InstructionInput } from '@/lib/rl-instruction';
import { emptyDetails, type InstructionDetails, type Selection } from '@/lib/rl-selection';
import type { InstructionItemRow } from '@/services/rl-instruction-service';

export const TICKETS_HREF = '/reverse-logistic?tab=tickets';

interface InstructionDraft {
  selected: Selection<InstructionItemRow>;
  setSelected: (selected: Selection<InstructionItemRow>) => void;
  details: InstructionDetails;
  setDetails: (details: InstructionDetails) => void;
  /** AWB keluar per barang. */
  awbs: Record<string, string>;
  setAwbs: (awbs: Record<string, string>) => void;
  clear: () => void;
  /** Pesan dari tiket yang terakhir dibuat, ditampilkan di Daftar Tiket. */
  createdMessage: string | null;
  setCreatedMessage: (message: string | null) => void;
}

const DraftContext = createContext<InstructionDraft | null>(null);

/**
 * Pilihan barang dan isian instruksi (Issue #141). Dipasang di layout supaya tetap ada saat RL mengganti filter,
 * membuka halaman berikutnya, atau bolak-balik antara Pilih Barang dan Preview.
 */
export function InstructionSelectionProvider({ children }: { children: React.ReactNode }) {
  const [selected, setSelected] = useState<Selection<InstructionItemRow>>(new Map());
  const [details, setDetails] = useState(emptyDetails);
  const [awbs, setAwbs] = useState<Record<string, string>>({});
  const [createdMessage, setCreatedMessage] = useState<string | null>(null);

  const clear = () => {
    setSelected(new Map());
    setDetails(emptyDetails);
    setAwbs({});
  };

  return (
    <DraftContext.Provider value={{ selected, setSelected, details, setDetails, awbs, setAwbs, clear, createdMessage, setCreatedMessage }}>
      {children}
    </DraftContext.Provider>
  );
}

export function useInstructionSelection(): InstructionDraft {
  const draft = useContext(DraftContext);
  if (!draft) throw new Error('useInstructionSelection dipakai di luar InstructionSelectionProvider.');
  return draft;
}

/** Kirim instruksi ke server, lalu buka Daftar Tiket. Kalau gagal, pilihan dan isiannya tetap ada. */
export function useSubmitInstructions() {
  const router = useRouter();
  const { clear, setCreatedMessage } = useInstructionSelection();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(instructions: InstructionInput[]) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/reverse-logistic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instructions }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      // Satu transition, supaya halaman kosong tidak sempat tampil sebelum Daftar Tiket terbuka.
      startTransition(() => {
        router.replace(TICKETS_HREF);
        setCreatedMessage(json.message);
        clear();
      });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return { submit, busy, error };
}

/** Hasil submit terakhir, di atas Daftar Tiket. */
export function CreatedNotice() {
  const { createdMessage, setCreatedMessage } = useInstructionSelection();
  if (!createdMessage) return null;
  return (
    <p role="status" className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg border bg-emerald-50 border-emerald-200 text-xs font-medium text-emerald-800">
      {createdMessage}
      <button type="button" className="underline" onClick={() => setCreatedMessage(null)}>Tutup</button>
    </p>
  );
}
