/** Ringkasan isi storage per tipe bin (Issue #51). Bin tidak punya batas kapasitas (Issue #101). */
export const BIN_TYPE_LABELS: Record<string, string> = {
    INBOUND_STAGING: 'Inbound Staging',
    QC_AREA: 'QC Area',
    RESTOCK: 'Restock',
    CLEARANCE: 'Clearance',
    QUARANTINE: 'Quarantine',
    SCRAP: 'Scrap',
    MERCHANT_RETURN: 'Merchant Return',
    OUTBOUND_STAGING: 'Outbound Staging',
    NOT_MATCH: 'Notmatch',
    KEEP_LOG: 'Keep Log',
    KEEP_WH: 'Keep WH',
    KEEP_PO: 'Keep PO',
    BKP: 'BKP',
    MP_INTERNATIONAL: 'MP International',
};

export interface BinOccupancy {
    binType: string;
    currentOccupancy: number;
}

export function summarizeByType(bins: BinOccupancy[]) {
    const groups = new Map<string, BinOccupancy[]>();
    for (const bin of bins) groups.set(bin.binType, [...(groups.get(bin.binType) ?? []), bin]);

    return Object.keys(BIN_TYPE_LABELS)
        .filter((type) => groups.has(type))
        .map((type) => {
            const list = groups.get(type)!;
            return {
                binType: type,
                label: BIN_TYPE_LABELS[type],
                binCount: list.length,
                occupied: list.reduce((n, b) => n + b.currentOccupancy, 0),
            };
        });
}

/** Area transit, bukan tempat menyimpan barang. */
export const TRANSIT_BIN_TYPES = ['INBOUND_STAGING', 'QC_AREA', 'OUTBOUND_STAGING'] as const;
export const isTransitBin = (binType: string) => (TRANSIT_BIN_TYPES as readonly string[]).includes(binType);

/** Alasan bin tidak bisa menjadi tujuan Putaway atau Relokasi, atau null. */
export const binProblem = (bin: { code: string; binType: string }): string | null =>
    isTransitBin(bin.binType) ? `${bin.code} adalah area ${BIN_TYPE_LABELS[bin.binType]}, bukan rak penyimpanan.` : null;

/** Nama storage tempat barang tersimpan, atau null bila belum di rak. */
export const storageLabel = (bin: { binType: string } | null): string | null =>
    bin && !isTransitBin(bin.binType) ? (BIN_TYPE_LABELS[bin.binType] ?? bin.binType) : null;

const QC_CATEGORY_BIN_TYPES = ['NOT_MATCH', 'KEEP_LOG', 'KEEP_WH', 'KEEP_PO', 'BKP', 'MP_INTERNATIONAL'];

/** Isi tempat penyimpanan saja, kategori hasil QC di urutan pertama. */
export function summarizeStorage(bins: BinOccupancy[]) {
    const all = summarizeByType(bins).filter((s) => !isTransitBin(s.binType));
    const isCategory = (s: { binType: string }) => QC_CATEGORY_BIN_TYPES.includes(s.binType);
    return [...all.filter(isCategory), ...all.filter((s) => !isCategory(s))];
}

/** Filter tab Per Bin, sesuai parameter di URL-nya. */
export interface BinFilter {
    /** Potongan kode bin. Kalau terisi, `type` diabaikan. */
    q: string;
    type: string;
    /** Kode bin yang isinya dibuka. Kosong bila sengaja ditutup, null bila belum dipilih. */
    bin: string | null;
}

/**
 * Bin yang tampil di tab Per Bin, dan yang isinya terbuka. Area transit tidak ikut, juga saat dicari, karena isinya bukan
 * stok yang disimpan SC (Issue #143). Pencarian langsung membuka bin yang kodenya persis atau satu-satunya.
 */
export function selectBins<T extends BinOccupancy & { code: string }>(bins: T[], { q, type, bin }: BinFilter) {
    // Tipe yang ada isinya lebih dulu.
    const types = summarizeStorage(bins).toSorted((a, b) => Number(b.occupied > 0) - Number(a.occupied > 0));
    const active = (!q && types.find((t) => t.binType === type)) || null;
    const code = q.toLowerCase();
    const listed = (active ? [active] : types)
        .flatMap((t) => bins.filter((b) => b.binType === t.binType))
        .filter((b) => b.code.toLowerCase().includes(code));

    const found = listed.find((b) => b.code.toLowerCase() === code) ?? (listed.length === 1 ? listed[0] : undefined);
    const opened = (q && bin === null ? found : listed.find((b) => b.code === bin)) ?? null;
    return { types, active, listed, opened };
}
