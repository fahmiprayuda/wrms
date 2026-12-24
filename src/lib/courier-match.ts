const OTHER_COURIER = 'Lainnya';

/** Ekspedisi di data master bila berbeda dari pilihan petugas, atau null bila tidak perlu diperingatkan. */
export function courierMismatch(selected: string, master: string | null | undefined): string | null {
    const expected = master?.trim();
    if (!expected || selected === OTHER_COURIER) return null;
    return expected.toLowerCase() === selected.trim().toLowerCase() ? null : expected;
}
