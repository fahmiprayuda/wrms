/** Aturan daftar paket pada sesi serah terima kurir. Murni, aman di client. */
export interface SessionPackage {
    rmaNumber: string;
    trackingNumber: string;
}

/** Paket di daftar yang RMA atau AWB-nya sama dengan salah satu kode, atau null. */
export function findScannedPackage<T extends SessionPackage>(items: T[], ...codes: (string | null | undefined)[]): T | null {
    const wanted = new Set(codes.map((c) => c?.trim().toLowerCase()).filter(Boolean));
    return (
        items.find((it) => wanted.has(it.rmaNumber.toLowerCase()) || wanted.has(it.trackingNumber.toLowerCase())) ?? null
    );
}
