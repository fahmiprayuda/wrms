/** Umur pekerjaan yang menunggu. Murni, aman di client. */

/** Umur singkat: "< 1 jam", "5 jam", "2 hari". */
export function ageLabel(since: Date | string, now: Date = new Date()): string {
    const hours = Math.floor((now.getTime() - new Date(since).getTime()) / 3_600_000);
    if (hours < 1) return '< 1 jam';
    if (hours < 24) return `${hours} jam`;
    return `${Math.floor(hours / 24)} hari`;
}

/** Waktu tunggu: "baru saja", "25 menit lalu", "3 jam lalu", "2 hari lalu". */
export function agoLabel(since: Date | string, now: Date = new Date()): string {
    const minutes = Math.floor((now.getTime() - new Date(since).getTime()) / 60_000);
    if (minutes < 1) return 'baru saja';
    if (minutes < 60) return `${minutes} menit lalu`;
    return `${ageLabel(since, now)} lalu`;
}

type MaybeDate = Date | null | undefined;

const pick = (dates: MaybeDate[], choose: (...times: number[]) => number): Date | null => {
    const times = dates.flatMap((d) => (d ? [d.getTime()] : []));
    return times.length > 0 ? new Date(choose(...times)) : null;
};

export const latestOf = (...dates: MaybeDate[]) => pick(dates, Math.max);
export const oldestOf = (dates: MaybeDate[]) => pick(dates, Math.min);
