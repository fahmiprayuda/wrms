/** Aturan satu AWB yang membawa beberapa RMA (Issue #77). Murni, aman di client. */
import { isValidKoli, KOLI_RANGE_MESSAGE, MERGED_KOLI } from '@/constants/koli';

export interface AwbPackage {
    rmaNumber: string;
    trackingNumber: string;
}
type KoliPackage = AwbPackage & { koliCount: number };

const normalize = (code: string) => code.trim().toUpperCase();
export const isSameCode = (a: string, b: string) => normalize(a) === normalize(b);

export const withAwb = <T extends { trackingNumber: string }>(items: T[], awb: string) =>
    items.filter((it) => isSameCode(it.trackingNumber, awb));

/** RMA di dalam AWB yang di-scan. Kosong bila kodenya adalah nomor RMA. */
export function rmasOfAwb(items: AwbPackage[], code: string): string[] {
    if (items.some((it) => isSameCode(it.rmaNumber, code))) return [];
    return [...new Set(withAwb(items, code).map((it) => it.rmaNumber))];
}

export const sharedAwbMessage = (awb: string, rmaNumbers: string[]) =>
    `AWB ${awb} berisi ${rmaNumbers.length} RMA (${rmaNumbers.join(', ')}). Scan Kode RMA satu per satu.`;

/** Alasan jumlah koli ditolak, atau null. `others` adalah paket lain di daftar yang sama. */
export function koliProblem(item: KoliPackage, others: KoliPackage[]): string | null {
    if (item.koliCount !== MERGED_KOLI) return isValidKoli(item.koliCount) ? null : KOLI_RANGE_MESSAGE;
    return withAwb(others, item.trackingNumber).some((it) => it.koliCount > MERGED_KOLI)
        ? null
        : `Isi koli minimal 1: belum ada box untuk AWB ${item.trackingNumber}.`;
}

/** Masalah koli pertama di seluruh daftar, atau null. */
export function findKoliProblem(items: KoliPackage[]): string | null {
    for (const item of items) {
        const problem = koliProblem(item, items);
        if (problem) return problem;
    }
    return null;
}

/** Paket satu box dengan paket terpilih yang belum ikut dipilih. */
export function missingBoxmates<T extends KoliPackage & { id: string }>(selected: T[], candidates: T[]): T[] {
    const ids = new Set(selected.map((s) => s.id));
    return candidates.filter((c) => {
        if (ids.has(c.id)) return false;
        return withAwb(selected, c.trackingNumber).some(
            (s) => s.koliCount === MERGED_KOLI || c.koliCount === MERGED_KOLI
        );
    });
}
