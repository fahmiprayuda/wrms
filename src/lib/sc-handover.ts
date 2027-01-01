/** Aturan tab Serahkan ke SC (Issue #94, #99). Murni, aman di client. */
import { MAX_WEIGHT_KG } from '@/constants/koli';
import type { BoxChoices } from '@/lib/sc-box';
import { isSameCode, rmasOfAwb, sharedAwbMessage } from '@/lib/shared-awb';

interface ScanTarget {
    rmaNumber: string;
    awbs: string[];
}

export type ScanMatch<T> =
    | { entry: T }
    /** Satu RMA dengan beberapa barang: petugas yang memilih, karena kodenya sama (Issue #139). */
    | { choices: T[] }
    | { problem: 'SHARED_AWB' | 'NOT_FOUND'; message: string };

/** Barang yang dimaksud kode scan, atau alasan kenapa tidak bisa dipilih. */
export function matchScan<T extends ScanTarget>(entries: T[], code: string): ScanMatch<T> {
    const awbRmas = rmasOfAwb(
        entries.flatMap((e) => e.awbs.map((awb) => ({ rmaNumber: e.rmaNumber, trackingNumber: awb }))),
        code
    );
    if (awbRmas.length > 1) return { problem: 'SHARED_AWB', message: sharedAwbMessage(code, awbRmas) };
    const byRma = entries.filter((e) => isSameCode(e.rmaNumber, code));
    const found = byRma.length > 0 ? byRma : entries.filter((e) => e.awbs.some((awb) => isSameCode(awb, code)));
    if (found.length === 0) return { problem: 'NOT_FOUND', message: `${code} tidak ada di daftar siap serah.` };
    return found.length === 1 ? { entry: found[0] } : { choices: found };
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

/**
 * Isian tab Serahkan ke SC. Centang dan berat sengaja terpisah: melepas centang berarti "tidak ikut diserahkan",
 * bukan "hapus beratnya".
 */
export interface HandoverDraft {
    picked: string[];
    /** Isi kolom berat per barang, termasuk yang tidak dicentang. */
    weights: Record<string, string>;
    /** Tanda satu box yang diubah QC. Yang tidak diubah mengikuti box asalnya. */
    boxes: BoxChoices;
    notes: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** Baca draft dari browser. Barang yang sudah tidak siap diserahkan dibuang. */
export function parseHandoverDraft(raw: string | null, readyIds: string[]): HandoverDraft {
    let draft: unknown = null;
    try {
        draft = JSON.parse(raw ?? 'null');
    } catch {
        // Draft rusak: mulai dari kosong.
    }
    if (!isRecord(draft)) return { picked: [], weights: {}, boxes: {}, notes: '' };

    const ready = new Set(readyIds);
    // Draft sebelum Issue #99 menyimpan centang dan berat sebagai satu data `picks`.
    const legacy = isRecord(draft.picks) ? draft.picks : null;
    const picked = legacy ? Object.keys(legacy) : Array.isArray(draft.picked) ? draft.picked : [];
    const weights = legacy ?? (isRecord(draft.weights) ? draft.weights : {});
    const texts = (values: Record<string, unknown>) =>
        Object.fromEntries(Object.entries(values).filter((e): e is [string, string] => ready.has(e[0]) && typeof e[1] === 'string'));
    return {
        picked: picked.filter((id): id is string => typeof id === 'string' && ready.has(id)),
        weights: texts(weights),
        boxes: isRecord(draft.boxes) ? texts(draft.boxes) : {},
        notes: typeof draft.notes === 'string' ? draft.notes : '',
    };
}

export const HANDOVER_FILTERS = ['ALL', 'UNPICKED', 'UNWEIGHED'] as const;
export type HandoverFilter = (typeof HANDOVER_FILTERS)[number];

/** Belum ditimbang hanya berlaku untuk yang dicentang, karena hanya itu yang akan diserahkan. */
export function matchesHandoverFilter(filter: HandoverFilter, isPicked: boolean, weight: string): boolean {
    if (filter === 'UNPICKED') return !isPicked;
    if (filter === 'UNWEIGHED') return isPicked && !weight.trim();
    return true;
}
