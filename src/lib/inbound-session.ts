/** Aturan daftar paket pada sesi serah terima kurir. Murni, aman di client. */
import { isSameCode } from '@/lib/shared-awb';

/** Paket di daftar dengan RMA yang sama, atau null. AWB boleh sama karena bisa berisi beberapa RMA. */
export function findScannedPackage<T extends { rmaNumber: string }>(items: T[], rma: string): T | null {
    return items.find((it) => isSameCode(it.rmaNumber, rma)) ?? null;
}
