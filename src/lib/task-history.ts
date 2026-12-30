/** Riwayat Task yang sudah selesai (Issue #129). Murni, tanpa akses database. */
import { startOfWibDay, todayInWib } from '@/lib/wib';

export const TASK_HISTORY_DAYS = 7;
export const TASK_HISTORY_LIMIT = 100;

const DAY_MS = 86_400_000;

/** Awal hari pertama yang tampil; hari ini ikut dihitung. */
export const historyStart = (now: Date) => new Date(startOfWibDay(now).getTime() - (TASK_HISTORY_DAYS - 1) * DAY_MS);

/** Satu pekerjaan selesai: per manifest, atau per petugas per hari bila pekerjaannya tanpa manifest. */
export interface TaskHistoryEntry {
    action: string;
    label: string;
    personId: string;
    person: string;
    manifestNumber: string | null;
    rmaNumbers: string[];
    /** Waktu yang terakhir selesai di baris ini. */
    finishedAt: Date;
}

export interface TaskHistoryDay {
    /** Tanggal WIB, YYYY-MM-DD. */
    date: string;
    title: string;
    isToday: boolean;
    entries: TaskHistoryEntry[];
}

const fullDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeZone: 'Asia/Jakarta' });
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

/** "14.32 WIB". */
export const wibClock = (date: Date) => `${clock.format(date)} WIB`;

/** `entries` sudah urut dari yang terbaru, dan urutannya dipertahankan. */
export function groupHistoryByDay(entries: TaskHistoryEntry[], now: Date = new Date()): TaskHistoryDay[] {
    const today = todayInWib(now);
    const yesterday = todayInWib(new Date(now.getTime() - DAY_MS));
    const days = new Map<string, TaskHistoryDay>();
    for (const entry of entries) {
        const date = todayInWib(entry.finishedAt);
        const title = date === today ? 'Hari ini' : date === yesterday ? 'Kemarin' : fullDate.format(entry.finishedAt);
        if (!days.has(date)) days.set(date, { date, title, isToday: date === today, entries: [] });
        days.get(date)!.entries.push(entry);
    }
    return [...days.values()];
}
