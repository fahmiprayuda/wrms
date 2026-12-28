/** PIC In dan PIC Out Stock Control: petugas yang memegang barangnya, bisa berbeda dari akun yang login (Issue #121). */
import { z } from 'zod';
import { canReceiveInWarehouse } from '@/lib/permissions';

/** Kosong berarti akun yang login. */
export const picIdSchema = z.string().min(1).optional();

export interface PicOption {
    id: string;
    name: string;
}

/** Alasan petugas lain tidak bisa dicatat sebagai PIC, atau null. `isGiver` berarti dia yang menyerahkan barangnya. */
export function picProblem(pic: { isActive: boolean; role: string } | null, isGiver = false): string | null {
    if (isGiver) return 'PIC In harus petugas lain, bukan yang menyerahkan barangnya.';
    return pic?.isActive && canReceiveInWarehouse(pic.role) ? null : 'PIC harus Operator atau Warehouse Lead yang aktif.';
}
