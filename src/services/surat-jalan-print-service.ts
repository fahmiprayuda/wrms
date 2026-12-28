/** Surat jalan Inbound → QC yang belum dicetak dan pencatatan cetak pertamanya (Issue #103). */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { canSeePrintNotifications, recordPrintSchema, rejectedCount, type PendingPrint } from '@/lib/print-notification';

const person = { select: { name: true } } as const;

/** Sudah ditutup QC dan belum dicetak. Manifest dari sebelum Issue #103 tidak perlu dicetak. */
export const AWAITING_PRINT = { needsPrint: true, printedAt: null, completedAt: { not: null } } satisfies Prisma.QcHandoverManifestWhereInput;

export class SuratJalanPrintService {
    /** Sejak kapan setiap surat jalan menunggu dicetak. */
    static async getAwaitingSince() {
        const manifests = await prisma.qcHandoverManifest.findMany({ where: AWAITING_PRINT, select: { completedAt: true } });
        return manifests.map((m) => m.completedAt);
    }

    /** Yang belum dicetak, dari yang paling lama menunggu. */
    static async getPending(role: string | null | undefined): Promise<PendingPrint[]> {
        if (!canSeePrintNotifications(role)) throw new Error('Notifikasi surat jalan hanya untuk Operator.');
        const manifests = await prisma.qcHandoverManifest.findMany({
            where: AWAITING_PRINT,
            orderBy: { completedAt: 'asc' },
            select: {
                id: true,
                manifestNumber: true,
                totalPackages: true,
                completedAt: true,
                receivedByQcName: true,
                handedOverBy: person,
                completedBy: person,
            },
        });
        if (manifests.length === 0) return [];

        // Kasus tolakan bisa pindah ke manifest berikutnya, jadi jumlahnya diambil dari catatan Selesai Terima.
        const logs = await prisma.auditLog.findMany({
            where: {
                entityType: 'QcHandoverManifest',
                entityId: { in: manifests.map((m) => m.id) },
                action: 'QC_HANDOVER_COMPLETED',
            },
            select: { entityId: true, newState: true },
        });
        const rejected = new Map(logs.map((l) => [l.entityId, rejectedCount(l.newState)]));

        return manifests.map((m) => ({
            id: m.id,
            manifestNumber: m.manifestNumber,
            packages: m.totalPackages,
            rejected: rejected.get(m.id) ?? 0,
            handedOverByName: m.handedOverBy.name,
            receivedByName: m.completedBy?.name ?? m.receivedByQcName ?? '-',
            completedAt: m.completedAt!.toISOString(),
        }));
    }

    /** Catat cetak pertama. Cetak ulang dan manifest lama dibiarkan tanpa mengubah apa pun. */
    static async recordPrint(input: unknown, userId: string): Promise<{ recorded: boolean }> {
        const { manifestId } = recordPrintSchema.parse(input);

        return await prisma.$transaction(async (tx) => {
            const printedAt = new Date();
            // Syarat printedAt kosong membuat hanya satu dari cetak yang bersamaan yang tercatat.
            const { count } = await tx.qcHandoverManifest.updateMany({
                where: { id: manifestId, ...AWAITING_PRINT },
                data: { printedAt, printedById: userId },
            });
            const manifest = await tx.qcHandoverManifest.findUnique({
                where: { id: manifestId },
                select: { manifestNumber: true, completedAt: true },
            });
            if (!manifest) throw new Error('Manifest tidak ditemukan.');
            if (!manifest.completedAt) throw new Error(`${manifest.manifestNumber} belum selesai diterima QC, jadi belum bisa dicetak.`);
            if (count === 0) return { recorded: false };

            await tx.auditLog.create({
                data: {
                    entityType: 'QcHandoverManifest',
                    entityId: manifestId,
                    action: 'SURAT_JALAN_PRINTED',
                    previousState: { printedAt: null },
                    newState: { qcManifestNumber: manifest.manifestNumber, printedAt: printedAt.toISOString() },
                    performedById: userId,
                },
            });
            return { recorded: true };
        });
    }
}
