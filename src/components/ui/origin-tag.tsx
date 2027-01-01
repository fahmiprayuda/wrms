/** Keterangan barang dari paket susulan, misalnya "Follow-up #2 · Kelengkapan" (Issue #139). */
export function OriginTag({ origin }: { origin: string | null | undefined }) {
    if (!origin) return null;
    return <div className="font-sans text-[11px] font-medium text-[#0A66C2] whitespace-nowrap">{origin}</div>;
}
