import { History } from 'lucide-react';

/** Pemberitahuan bahwa isian form berasal dari draft di browser (lihat `useFormDraft`). */
export function DraftNotice({ onStartOver, disabled }: { onStartOver: () => void; disabled?: boolean }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-blue-50 border border-blue-200 text-xs text-blue-900"
    >
      <span className="flex items-center gap-2">
        <History className="w-4 h-4 text-[#0A66C2] shrink-0" />
        Isian sebelumnya dipulihkan dan belum disimpan.
      </span>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (window.confirm('Hapus isian ini dan mulai dari awal?')) onStartOver();
        }}
        className="font-semibold text-[#0A66C2] hover:underline disabled:opacity-50"
      >
        Mulai dari awal
      </button>
    </div>
  );
}
