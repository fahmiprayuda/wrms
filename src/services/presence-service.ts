/** Waktu terakhir user membuka aplikasi (Issue #79). */
import { prisma } from '@/lib/prisma';

export class PresenceService {
    // Raw query supaya `updatedAt` akun tidak ikut berubah setiap menit.
    static async touch(userId: string) {
        await prisma.$executeRaw`UPDATE users SET "lastSeenAt" = CAST(${new Date().toISOString().slice(0, 23)}::text AS timestamp) WHERE id = ${userId}`;
    }

    /** Dianggap offline saat logout, tanpa menghapus waktu terakhir aktif. */
    static async leave(userId: string) {
        await prisma.$executeRaw`UPDATE users SET "lastSeenAt" = "lastSeenAt" - INTERVAL '3 minutes' WHERE id = ${userId}`;
    }
}
