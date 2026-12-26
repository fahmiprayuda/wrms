/** Aturan tab Serahkan ke SC (Issue #94). Murni, aman di client. */
import { MAX_WEIGHT_KG } from '@/constants/koli';
import { isSameCode, rmasOfAwb, sharedAwbMessage } from '@/lib/shared-awb';

interface ScanTarget {
    rmaNumber: string;
    awbs: string[];
}

/** RMA yang dimaksud kode scan, atau alasan kenapa tidak bisa dipilih. */
export function matchScan<T extends ScanTarget>(entries: T[], code: string): { entry: T } | { problem: 'SHARED_AWB' | 'NOT_FOUND'; message: string } {
    const awbRmas = rmasOfAwb(
        entries.flatMap((e) => e.awbs.map((awb) => ({ rmaNumber: e.rmaNumber, trackingNumber: awb }))),
        code
    );
    if (awbRmas.length > 1) return { problem: 'SHARED_AWB', message: sharedAwbMessage(code, awbRmas) };
    const entry =
        entries.find((e) => isSameCode(e.rmaNumber, code)) ?? entries.find((e) => e.awbs.some((awb) => isSameCode(awb, code)));
    return entry ? { entry } : { problem: 'NOT_FOUND', message: `${code} tidak ada di daftar siap serah.` };
}

/** Berat dalam kg, atau null bila kosong. Hanya untuk teks yang lolos `weightProblem`. */
export const toKg = (text: string) => (text.trim() ? Number(Number(text.trim().replace(',', '.')).toFixed(3)) : null);

/** Alasan isi kolom berat ditolak, atau null. Kosong berarti tidak ditimbang. */
export function weightProblem(text: string): string | null {
    const value = text.trim();
    if (!value) return null;
    if (/[a-z]/i.test(value)) return `"${value}" bukan berat, dan kodenya tidak ada di daftar siap serah.`;
    if (!/^\d*[.,]?\d+$/.test(value)) return 'Isi berat dengan angka, misalnya 1,25.';
    const kg = toKg(value)!;
    if (kg <= 0) return 'Berat harus lebih dari 0 kg.';
    return kg > MAX_WEIGHT_KG ? `Berat maksimal ${MAX_WEIGHT_KG} kg.` : null;
}

/**
 * Memisahkan berat dari kode yang ter-scan ke kolom berat. Scanner menulis di belakang isi yang sudah ada,
 * jadi "1,25" lalu scan RMA1002 menjadi "1,25RMA1002".
 */
export function readWeightField(text: string, codes: string[]): { weight: string; scanned: string | null } {
    const value = text.trim();
    const scanned = codes
        .filter((c) => c && value.toUpperCase().endsWith(c.toUpperCase()))
        .reduce<string | null>((longest, c) => (c.length > (longest?.length ?? 0) ? c : longest), null);
    if (!scanned) return { weight: value, scanned: null };
    const before = value.slice(0, -scanned.length);
    return { weight: weightProblem(before) ? '' : before, scanned };
}
