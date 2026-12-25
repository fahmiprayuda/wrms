/** Status online user (Issue #79). Murni, aman di client. */
export const PRESENCE_PING_MS = 60_000;
/** Lebih dari dua ping, supaya satu ping yang terlambat tidak membuat status berkedip. */
const ONLINE_WINDOW_MS = 150_000;

const timeWib = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
const dateWib = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' });

export function getPresence(lastSeenAt: Date | null, now: Date = new Date()): { online: boolean; label: string } {
    if (!lastSeenAt) return { online: false, label: 'Offline' };
    if (now.getTime() - lastSeenAt.getTime() <= ONLINE_WINDOW_MS) return { online: true, label: 'Online' };
    const isToday = dateWib.format(lastSeenAt) === dateWib.format(now);
    return { online: false, label: `Offline · terakhir ${(isToday ? timeWib : dateWib).format(lastSeenAt)}` };
}
