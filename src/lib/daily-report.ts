/** Laporan Harian: periode dan hitungan tiap kolom (Issue #131). Murni, dipakai halaman dan export. */
import { todayInWib, WIB_OFFSET_MS } from '@/lib/wib';

const DAY_MS = 86_400_000;

export const REPORT_VIEWS = ['day', 'week', 'month'] as const;
export type ReportView = (typeof REPORT_VIEWS)[number];
export const REPORT_VIEW_LABELS: Record<ReportView, string> = { day: 'Harian', week: 'Mingguan', month: 'Bulanan' };
/** Banyaknya periode saat rentang tanggalnya belum dipilih, termasuk yang sedang berjalan. */
export const DEFAULT_PERIODS: Record<ReportView, number> = { day: 7, week: 8, month: 12 };

export interface ReportFilter {
    view: ReportView;
    /** Tanggal WIB, inklusif. */
    from: string;
    to: string;
}

/** Query URL untuk filter ini, dipakai tautan di halaman dan export. */
export const reportQuery = ({ view, from, to }: ReportFilter) => new URLSearchParams({ view, from, to });

/** Satu baris laporan. `end` eksklusif. */
export interface Period {
    /** Tanggal WIB hari pertamanya, sekaligus kuncinya. */
    date: string;
    start: Date;
    end: Date;
    /** Belum selesai, jadi angkanya masih bertambah. */
    running: boolean;
}

/** Tanggal kalender dihitung sebagai UTC supaya tidak ikut zona waktu server. */
const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
const startOf = (date: string) => new Date(`${date}T00:00:00+07:00`);

/** Hari pertama periode yang memuat tanggal ini. Minggu dimulai Senin. */
export function periodStart(view: ReportView, date: string): string {
    if (view === 'month') return `${date.slice(0, 7)}-01`;
    if (view === 'week') return addDays(date, -((new Date(date).getUTCDay() + 6) % 7));
    return date;
}

/** Hari pertama periode setelah atau sebelum periode ini; `step` boleh negatif. */
function shiftPeriod(view: ReportView, start: string, step: number): string {
    if (view === 'day') return addDays(start, step);
    if (view === 'week') return addDays(start, step * 7);
    const [year, month] = start.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1 + step, 1)).toISOString().slice(0, 10);
}

/** Rentang saat halamannya baru dibuka. */
export function defaultRange(view: ReportView, now: Date = new Date()): { from: string; to: string } {
    const to = todayInWib(now);
    return { from: shiftPeriod(view, periodStart(view, to), 1 - DEFAULT_PERIODS[view]), to };
}

/**
 * Periode dari yang paling lama. Minggu dan bulan selalu utuh walaupun rentangnya mulai di tengah, supaya
 * angkanya bisa dibandingkan. Periode yang belum mulai tidak ikut.
 */
export function buildPeriods({ view, from, to }: ReportFilter, now: Date = new Date()): Period[] {
    const today = todayInWib(now);
    const last = to < today ? to : today;
    const periods: Period[] = [];
    for (let date = periodStart(view, from); date <= last; date = shiftPeriod(view, date, 1)) {
        const end = startOf(shiftPeriod(view, date, 1));
        periods.push({ date, start: startOf(date), end, running: end > now });
    }
    return periods;
}

const format = (options: Intl.DateTimeFormatOptions) => {
    const formatter = new Intl.DateTimeFormat('id-ID', { ...options, timeZone: 'Asia/Jakarta' });
    return (date: Date) => formatter.format(date);
};
const longDay = format({ weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
const longMonth = format({ month: 'long', year: 'numeric' });
const shortDay = format({ day: 'numeric', month: 'short' });
const shortMonth = format({ month: 'short', year: '2-digit' });
const fullDay = format({ day: 'numeric', month: 'short', year: 'numeric' });
const clock = format({ hour: '2-digit', minute: '2-digit' });

/** "Rabu, 30 Des 2026", "28 Des – 3 Jan 2027", "Desember 2026". */
export function periodLabel(view: ReportView, { start, end }: Period): string {
    if (view === 'day') return longDay(start);
    if (view === 'month') return longMonth(start);
    return `${shortDay(start)} – ${fullDay(new Date(end.getTime() - 1))}`;
}

/** Label pendek untuk sumbu grafik. Minggu ditulis hari Seninnya. */
export const periodTick = (view: ReportView, { start }: Period) => (view === 'month' ? shortMonth(start) : shortDay(start));

/** Satu paket yang datang. */
export interface ArrivalFact {
    /** Menghubungkan kedatangan dengan kasusnya. */
    id: string;
    rmaNumber: string;
    arrivedAt: Date;
    koli: number;
    /** Diserahkan Inbound ke QC. */
    sentToQcAt: Date | null;
    /** Hasil QC pertama. Edit setelahnya tidak dihitung. */
    firstQcAt: Date | null;
    /** RMA dibatalkan, jadi tidak lagi menunggu QC. */
    cancelled: boolean;
}

/** Satu kasus: ditolak QC atau investigasi. */
export interface CaseFact {
    /** Kedatangan yang belum di-QC saat kasusnya dibuka; null untuk kasus barang yang sudah di-QC. */
    arrivalId: string | null;
    rmaNumber: string;
    openedAt: Date;
    closedAt: Date | null;
    /** Ditutup sebagai hilang. */
    lost: boolean;
    /** Pertama kali diserahkan ke QC, untuk paket yang ditolak. Di kedatangannya sudah dikosongkan. */
    sentToQcAt: Date | null;
}

/** Satu masa simpan di Stock Control. Pindah storage tidak memutusnya. */
export interface StockFact {
    rmaNumber: string;
    enteredAt: Date;
    exitedAt: Date | null;
}

export interface EventFact {
    rmaNumber: string;
    at: Date;
}

export interface ReportFacts {
    arrivals: ArrivalFact[];
    cases: CaseFact[];
    reQc: EventFact[];
    stock: StockFact[];
    shipped: (EventFact & { koliId: string })[];
}

/** Kejadian selama periode; bisa dijumlahkan antar periode. */
export const EVENT_KEYS = ['inbound', 'doneQc', 'reQc', 'opened', 'closed', 'lost', 'stockIn', 'stockOut', 'outbound'] as const;
/** Sisa di akhir periode. Barang yang sama bisa muncul di beberapa periode, jadi tidak dijumlahkan. */
export const REMAINING_KEYS = ['pendingQc', 'atInbound', 'investigation', 'stock'] as const;
export type EventKey = (typeof EVENT_KEYS)[number];
export type RemainingKey = (typeof REMAINING_KEYS)[number];
export type ReportKey = EventKey | RemainingKey;

export const REPORT_KEY_LABELS: Record<ReportKey, string> = {
    inbound: 'Inbound',
    doneQc: 'Done QC',
    reQc: 'Re-QC',
    pendingQc: 'Pending QC',
    atInbound: 'Pending QC, masih di Inbound',
    investigation: 'Investigasi',
    opened: 'Investigasi, kasus baru',
    closed: 'Investigasi, selesai',
    lost: 'Investigasi, hilang',
    stock: 'Stock Control',
    stockIn: 'Stock Control, masuk',
    stockOut: 'Stock Control, keluar',
    outbound: 'Outbound',
};
export const isReportKey = (key: string): key is ReportKey => Object.hasOwn(REPORT_KEY_LABELS, key);
export const isRemaining = (key: ReportKey): key is RemainingKey => (REMAINING_KEYS as readonly string[]).includes(key);

/** Satu RMA bisa datang lebih dari satu paket. Tiap paket punya form QC dan, sejak Issue #139, stok sendiri. */
const PACKAGE_KEYS: ReportKey[] = ['inbound', 'doneQc', 'pendingQc', 'atInbound'];
const STOCK_KEYS: ReportKey[] = ['stock', 'stockIn', 'stockOut'];
export const reportUnit = (key: ReportKey) => (PACKAGE_KEYS.includes(key) ? 'paket' : STOCK_KEYS.includes(key) ? 'barang' : 'RMA');

/** Yang bisa tercatat berkali-kali untuk satu RMA: beberapa kasus, atau beberapa koli. Dihitung sekali. */
const ONCE_PER_RMA: ReportKey[] = ['investigation', 'opened', 'closed', 'lost', 'outbound'];

/** Satu baris daftar di belakang angka. `at` adalah waktu kejadiannya, atau sejak kapan untuk sisa di akhir periode. */
export type ReportEntry = EventFact;

export interface ReportRow {
    period: Period;
    /** Angka di tabel adalah panjang daftarnya, jadi keduanya selalu sama. Urut dari yang paling awal. */
    entries: Record<ReportKey, ReportEntry[]>;
    inboundKoli: number;
    outboundKoli: number;
}

const isBefore = (date: Date | null, limit: Date): date is Date => date !== null && date < limit;

/** Kedatangan ini sedang dicari atau hilang pada waktu itu, jadi dihitung di Investigasi, bukan Pending QC. */
const isMissingAt = (cases: CaseFact[], at: Date) =>
    cases.some((c) => c.openedAt < at && (c.lost || !isBefore(c.closedAt, at)));

/** Dari yang paling awal, dan satu RMA cukup sekali: per hari untuk kejadian, per periode untuk sisa. */
function finishEntries(key: ReportKey, entries: ReportEntry[]): ReportEntry[] {
    entries.sort((x, y) => x.at.getTime() - y.at.getTime() || (x.rmaNumber < y.rmaNumber ? -1 : 1));
    if (!ONCE_PER_RMA.includes(key)) return entries;
    const seen = new Set<string>();
    return entries.filter(({ rmaNumber, at }) => {
        // Per hari supaya jumlah hariannya sama dengan jumlah minggu dan bulannya.
        const id = isRemaining(key) ? rmaNumber : `${rmaNumber}|${Math.floor((at.getTime() + WIB_OFFSET_MS) / DAY_MS)}`;
        return seen.size < seen.add(id).size;
    });
}

export function buildReport(periods: Period[], facts: ReportFacts): ReportRow[] {
    const rows = periods.map((period) => ({
        period,
        entries: Object.fromEntries(Object.keys(REPORT_KEY_LABELS).map((key) => [key, []])) as unknown as Record<ReportKey, ReportEntry[]>,
        inboundKoli: 0,
        outboundKolis: new Set<string>(),
    }));
    type Row = (typeof rows)[number];

    /** Periode pertama yang berakhir setelah waktu ini. */
    const firstEndingAfter = (at: Date) => {
        let low = 0;
        let high = rows.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (rows[middle].period.end > at) high = middle;
            else low = middle + 1;
        }
        return low;
    };
    const event = (key: EventKey, rmaNumber: string, at: Date | null): Row | undefined => {
        const row = at ? rows[firstEndingAfter(at)] : undefined;
        if (!at || !row || at < row.period.start) return undefined;
        row.entries[key].push({ rmaNumber, at });
        return row;
    };
    /** Sisa di akhir setiap periode, dari `since` sampai sebelum `until`. */
    const remaining = (since: Date, until: Date | null, visit: (row: Row, end: Date) => void) => {
        for (let i = firstEndingAfter(since); i < rows.length && !isBefore(until, rows[i].period.end); i++) {
            visit(rows[i], rows[i].period.end);
        }
    };

    const casesByArrival = new Map<string, CaseFact[]>();
    for (const c of facts.cases) {
        if (c.arrivalId) casesByArrival.set(c.arrivalId, [...(casesByArrival.get(c.arrivalId) ?? []), c]);
        const entry = { rmaNumber: c.rmaNumber, at: c.openedAt };
        event('opened', c.rmaNumber, c.openedAt);
        event(c.lost ? 'lost' : 'closed', c.rmaNumber, c.closedAt);
        remaining(c.openedAt, c.closedAt, (row) => row.entries.investigation.push(entry));
    }

    for (const a of facts.arrivals) {
        const arrived = event('inbound', a.rmaNumber, a.arrivedAt);
        if (arrived) arrived.inboundKoli += a.koli;
        event('doneQc', a.rmaNumber, a.firstQcAt);
        if (a.cancelled) continue;

        const cases = casesByArrival.get(a.id) ?? [];
        const entry = { rmaNumber: a.rmaNumber, at: a.arrivedAt };
        remaining(a.arrivedAt, a.firstQcAt, (row, end) => {
            if (isMissingAt(cases, end)) return;
            row.entries.pendingQc.push(entry);
            const sentToQc = isBefore(a.sentToQcAt, end) || cases.some((c) => isBefore(c.sentToQcAt, end));
            if (!sentToQc) row.entries.atInbound.push(entry);
        });
    }

    for (const s of facts.stock) {
        const entry = { rmaNumber: s.rmaNumber, at: s.enteredAt };
        event('stockIn', s.rmaNumber, s.enteredAt);
        event('stockOut', s.rmaNumber, s.exitedAt);
        remaining(s.enteredAt, s.exitedAt, (row) => row.entries.stock.push(entry));
    }

    for (const { rmaNumber, at } of facts.reQc) event('reQc', rmaNumber, at);
    for (const { rmaNumber, at, koliId } of facts.shipped) event('outbound', rmaNumber, at)?.outboundKolis.add(koliId);

    return rows.map(({ period, entries, inboundKoli, outboundKolis }) => ({
        period,
        entries: Object.fromEntries((Object.keys(entries) as ReportKey[]).map((key) => [key, finishEntries(key, entries[key])])) as Record<ReportKey, ReportEntry[]>,
        inboundKoli,
        outboundKoli: outboundKolis.size,
    }));
}

export interface ReportTotals extends Record<EventKey, number> {
    inboundKoli: number;
    outboundKoli: number;
}

export function sumReport(rows: ReportRow[]): ReportTotals {
    const sum = (pick: (row: ReportRow) => number) => rows.reduce((n, row) => n + pick(row), 0);
    return {
        ...(Object.fromEntries(EVENT_KEYS.map((key) => [key, sum((row) => row.entries[key].length)])) as Record<EventKey, number>),
        inboundKoli: sum((row) => row.inboundKoli),
        outboundKoli: sum((row) => row.outboundKoli),
    };
}

/** Keterangan waktu di daftarnya: "sejak 28 Des 2026", "14.32 WIB", atau "30 Des 2026". */
export function entryTime(view: ReportView, key: ReportKey, { at }: ReportEntry): string {
    if (isRemaining(key)) return `sejak ${fullDay(at)}`;
    return view === 'day' ? `${clock(at)} WIB` : fullDay(at);
}
