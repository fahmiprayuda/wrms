import { describeChecks, type StoredChecks } from '@/lib/qc-form';

/** Hasil cek QC yang tersimpan, untuk detail QC Result dan halaman RMA. */
export function QcCheckList({ record }: { record: StoredChecks }) {
  return (
    <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {describeChecks(record).map(({ label, value }) => (
        <div key={label} className="p-2.5 rounded border border-slate-200">
          <dt className="text-[10px] text-slate-500">{label}</dt>
          <dd className="font-semibold text-slate-800 wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
