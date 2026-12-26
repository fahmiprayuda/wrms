'use client';

import { useEffect, useRef, useState } from 'react';

interface FormDraftOptions<T> {
  /** Kunci localStorage, unik per petugas dan data. `null` mematikan draft, misalnya untuk form terkunci. */
  key: string | null;
  /** Penanda data yang menjadi dasar isian. Draft yang dibuat dari dasar lain dibuang. */
  base: string;
  initial: () => T;
  /** Memeriksa isi draft. `null` bila tidak bisa dipakai lagi. */
  parse: (saved: unknown) => T | null;
}

function readDraft(key: string, base: string): unknown {
  try {
    const draft = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    return draft?.base === base ? draft.values : null;
  } catch {
    // Draft rusak atau penyimpanan diblokir: mulai dari isian awal.
    return null;
  }
}

function writeDraft(key: string, draft: { base: string; values: unknown } | null) {
  try {
    if (draft) window.localStorage.setItem(key, JSON.stringify(draft));
    else window.localStorage.removeItem(key);
  } catch {
    // Penyimpanan penuh atau diblokir: form tetap jalan tanpa draft.
  }
}

/** Isian form yang ikut tersimpan di browser, supaya tidak hilang saat halaman dimuat ulang (Issue #97). */
export function useFormDraft<T>({ key, base: currentBase, initial, parse }: FormDraftOptions<T>) {
  const [start] = useState(initial);
  // Isian tetap berdasar pada data saat form dibuka, walaupun halaman lalu memuat data yang lebih baru.
  const [base] = useState(currentBase);
  const [values, setValues] = useState(start);
  const [loaded, setLoaded] = useState(false);
  const [restored, setRestored] = useState(false);
  const submitted = useRef(false);

  // Draft hanya ada di browser, jadi dipulihkan setelah mount.
  useEffect(() => {
    const saved = key ? readDraft(key, base) : null;
    const draft = saved ? parse(saved) : null;
    if (draft) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lihat komentar di atas
      setValues(draft);
      setRestored(true);
    }
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hanya saat form dibuka
  }, []);

  // Isian yang belum disentuh tidak disimpan, sekaligus membersihkan draft yang tidak dipakai lagi.
  useEffect(() => {
    if (!key || !loaded || submitted.current) return;
    writeDraft(key, values === start ? null : { base, values });
  }, [key, loaded, base, values, start]);

  return {
    values,
    setValues,
    restored,
    /** Kembali ke isian awal dan buang draftnya. */
    reset: () => {
      setValues(start);
      setRestored(false);
    },
    /** Dipanggil setelah data tersimpan di server. */
    discard: () => {
      submitted.current = true;
      if (key) writeDraft(key, null);
    },
  };
}
