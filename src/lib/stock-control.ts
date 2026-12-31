/** Rekap Stock Control: filter dan isi kolomnya (Issue #121). Murni, dipakai halaman dan export. */
import { z } from 'zod';
import { INSTRUCTION_TYPE_LABELS, type InstructionType } from '@/lib/rl-instruction';
import { BIN_TYPE_LABELS } from '@/lib/storage';

export const STAY_VIEWS = ['AVAILABLE', 'OUT', 'ALL'] as const;
export type StayView = (typeof STAY_VIEWS)[number];
export const STAY_VIEW_LABELS: Record<StayView, string> = { AVAILABLE: 'Available', OUT: 'Out', ALL: 'All' };

const optionalDate = z.union([z.literal(''), z.iso.date('Format tanggal harus YYYY-MM-DD.')]);

const filterSchema = z
    .object({
        view: z.enum(STAY_VIEWS).catch('AVAILABLE'),
        q: z.string().trim(),
        /** Tanggal WIB, boleh hanya salah satu. */
        from: optionalDate,
        to: optionalDate,
    })
    .refine((f) => !f.from || !f.to || f.from <= f.to, { message: 'Tanggal awal tidak boleh melewati tanggal akhir.' });
export type StayFilter = z.infer<typeof filterSchema>;

/** Membaca filter dari URL. Dipakai halaman dan export supaya isinya selalu sama. */
export function parseStayFilter(params: URLSearchParams): StayFilter {
    const read = (key: string) => params.get(key) ?? '';
    const parsed = filterSchema.safeParse({ view: read('view'), q: read('q'), from: read('from'), to: read('to') });
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    return parsed.data;
}

/** Query URL dari filter, tanpa isian yang kosong. */
export const stayQuery = (filter: StayFilter) => new URLSearchParams(Object.entries(filter).filter(([, value]) => value));

/** Semua jenis tiket RL mengeluarkan barang dari Stock Control, ditambah barang yang hilang. */
export type StayExit = InstructionType | 'LOST';

export interface StayState {
    binCode: string | null;
    binType: string | null;
    exitedAt: Date | null;
    exitReason: StayExit | null;
    exitDetail: string | null;
}

export function stayStorage({ binCode, binType, exitedAt }: StayState): string {
    if (binCode) return [binType && BIN_TYPE_LABELS[binType], binCode].filter(Boolean).join(' · ');
    return exitedAt ? '-' : 'Belum putaway';
}

/**
 * Keterangan di QC → Packer untuk barang yang paket sebelumnya masih di SC, atau null (Issue #133).
 * `stays` adalah periode SC yang belum ditutup.
 */
export function pickFromStorageNote(stays: { binCode: string | null }[] = []): string | null {
    if (stays.length === 0) return null;
    const { binCode } = stays[0];
    const place = binCode ? `masih di ${binCode}` : 'masih di Stock Control, belum putaway';
    return `Paket sebelumnya ${place}. Ambil dulu sebelum diserahkan.`;
}

/** Isi kolom Keterangan. */
export function stayNote({ exitedAt, exitReason, exitDetail }: StayState): string {
    if (!exitedAt) return 'Available';
    if (!exitReason) return 'Keluar'; // Data lama yang alasannya tidak tercatat.
    if (exitReason === 'LOST') return exitDetail ? `Hilang (BAC ${exitDetail})` : 'Hilang';
    if (exitReason === 'RELOCATION') return exitDetail ? `Pindah storage ke ${exitDetail}` : 'Pindah storage';
    return [INSTRUCTION_TYPE_LABELS[exitReason], exitDetail].filter(Boolean).join(' · ');
}
