import React from 'react';

/** Catatan petugas SC saat checklist (Issue #99). Penanda "SC" membedakannya dari catatan QC. */
export function ScNote({ note }: { note: string | null | undefined }) {
    if (!note) return null;
    return (
        <div className="mt-1 text-slate-800 break-words">
            <span className="mr-1.5 px-1.5 py-0.5 rounded bg-sky-100 text-[10px] font-bold text-sky-900">SC</span>
            {note}
        </div>
    );
}
