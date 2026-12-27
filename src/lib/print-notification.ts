/** Notifikasi surat jalan Inbound → QC yang belum dicetak (Issue #103). Murni, aman di client. */
import { z } from 'zod';
import { todayInWib } from '@/lib/wib';

/** Setengah dari batas 1 menit, supaya satu permintaan yang gagal masih terkejar. */
export const PRINT_POLL_MS = 30_000;

export const canSeePrintNotifications = (role: string | null | undefined) => role === 'OPERATOR';

export const recordPrintSchema = z.object({ manifestId: z.string().min(1, 'Manifest wajib diisi.') });

export interface PendingPrint {
    id: string;
    manifestNumber: string;
    packages: number;
    rejected: number;
    handedOverByName: string;
    receivedByName: string;
    completedAt: string;
}

const timeWib = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
const dateWib = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' });

/** "pukul 14.20", atau "26 Des pukul 14.20" bila bukan hari ini. */
export function completedAtLabel(completedAt: string | Date, now: Date = new Date()): string {
    const at = new Date(completedAt);
    const time = `pukul ${timeWib.format(at)}`;
    return todayInWib(at) === todayInWib(now) ? time : `${dateWib.format(at)} ${time}`;
}

/** Kartu tetap kecil selama semua isinya sudah ada saat dikecilkan; surat jalan baru membukanya lagi. */
export const isCollapsed = (pending: { id: string }[], collapsedIds: string[]) =>
    pending.every((p) => collapsedIds.includes(p.id));

/** Keterangan di Manifest History. Null bila surat jalannya tidak ditagih, misalnya manifest lama. */
export function printStatusLabel(m: {
    needsPrint: boolean;
    printedAt: Date | null;
    printedBy: { name: string } | null;
}): string | null {
    if (!m.needsPrint) return null;
    if (!m.printedAt) return 'Belum dicetak';
    return `Dicetak ${m.printedBy?.name ?? '-'}, ${dateWib.format(m.printedAt)} ${timeWib.format(m.printedAt)}`;
}

/** Jumlah paket yang ditolak, dari audit log Selesai Terima. */
export function rejectedCount(newState: unknown): number {
    const rejected = (newState as { rejected?: unknown } | null)?.rejected;
    return Array.isArray(rejected) ? rejected.length : 0;
}
