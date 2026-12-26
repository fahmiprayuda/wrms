'use client';

import React, { useEffect, useId, useRef, useState } from 'react';

const GAP = 4;

/** Gaya satu pilihan (tombol atau link) di dalam ActionMenu. */
export const actionMenuItemClass =
  'flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none transition-colors disabled:text-slate-400 disabled:hover:bg-transparent disabled:cursor-not-allowed';

interface ActionMenuProps {
  /** Isi tombol pembuka. */
  trigger: React.ReactNode;
  /** Wajib diisi bila tombol pembuka hanya berisi ikon. */
  ariaLabel?: string;
  children: React.ReactNode;
}

/** Menu aksi per baris tabel. Tertutup setelah salah satu pilihannya ditekan. */
export function ActionMenu({ trigger, ariaLabel, children }: ActionMenuProps) {
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  // Posisi menu dihitung saat dibuka, jadi menu ditutup begitu tombolnya bergeser.
  useEffect(() => {
    if (!open) return;
    const close = () => menuRef.current?.hidePopover();
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const placeMenu = (e: React.ToggleEvent<HTMLDivElement>) => {
    const button = buttonRef.current?.getBoundingClientRect();
    if (e.newState !== 'open' || !button) return;
    const menu = e.currentTarget;
    // Menu masih display:none di tahap ini, jadi ditampilkan sebentar untuk mengukur tingginya.
    menu.style.display = 'block';
    const height = menu.offsetHeight;
    menu.style.display = '';
    const { clientWidth, clientHeight } = document.documentElement;
    const openUp = button.bottom + GAP + height > clientHeight;
    Object.assign(menu.style, {
      right: `${clientWidth - button.right}px`,
      top: openUp ? 'auto' : `${button.bottom + GAP}px`,
      bottom: openUp ? `${clientHeight - button.top + GAP}px` : 'auto',
    });
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        popoverTarget={menuId}
        aria-label={ariaLabel}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700 whitespace-nowrap hover:text-[#0A66C2] hover:border-[#0A66C2] transition-colors"
      >
        {trigger}
      </button>
      {/* popover tampil di atas halaman, jadi tidak terpotong oleh overflow tabel. */}
      <div
        ref={menuRef}
        id={menuId}
        popover="auto"
        data-open={open || undefined}
        onBeforeToggle={placeMenu}
        onToggle={(e) => setOpen(e.newState === 'open')}
        onClick={(e) => {
          if ((e.target as Element).closest('a, button')) menuRef.current?.hidePopover();
        }}
        className="fixed inset-auto m-0 min-w-44 py-1 rounded-md border border-slate-200 bg-white text-left shadow-lg cursor-default"
      >
        {children}
      </div>
    </>
  );
}
