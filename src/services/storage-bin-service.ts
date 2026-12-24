import type { BinType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { generateStorageBinCode } from '@/constants/rma';

export const createStorageBinSchema = z.object({
    binType: z.string().min(1, 'Kategori wajib dipilih.'),
    zone: z.number().int().positive('Zona harus angka positif.'),
    rack: z.number().int().positive('Rak harus angka positif.'),
    level: z.number().int().positive('Level harus angka positif.'),
    label: z.string().trim().min(2, 'Label minimal 2 karakter.').max(80),
    capacity: z.number().int().positive('Kapasitas harus lebih dari 0.'),
});
export type CreateStorageBinInput = z.infer<typeof createStorageBinSchema>;

export class StorageBinService {
    /**
     * Ambil semua bin, opsional difilter per kategori (BinType).
     */
    static async getAllBins(binType?: string) {
        return await prisma.inventoryBin.findMany({
            where: binType ? { binType: binType as BinType } : undefined,
            orderBy: [{ binType: 'asc' }, { zone: 'asc' }, { rack: 'asc' }, { level: 'asc' }],
        });
    }

    /**
     * Bikin bin storage baru dengan kode auto-generate dari koordinat Zona-Rak-Level (ADR-017).
     */
    static async createStorageBin(input: CreateStorageBinInput) {
        const validated = createStorageBinSchema.parse(input);
        const code = generateStorageBinCode(validated.binType, validated.zone, validated.rack, validated.level);

        const existingByCoordinate = await prisma.inventoryBin.findFirst({
            where: {
                binType: validated.binType as BinType,
                zone: validated.zone,
                rack: validated.rack,
                level: validated.level,
            },
        });
        if (existingByCoordinate) {
            throw new Error(
                `Bin di koordinat Zona ${validated.zone}/Rak ${validated.rack}/Level ${validated.level} untuk kategori ini sudah ada (${existingByCoordinate.code}).`
            );
        }

        return await prisma.inventoryBin.create({
            data: {
                code,
                label: validated.label,
                binType: validated.binType as BinType,
                capacity: validated.capacity,
                zone: validated.zone,
                rack: validated.rack,
                level: validated.level,
            },
        });
    }

    /**
     * Update kapasitas bin. Tidak boleh lebih kecil dari isi saat ini.
     */
    static async updateBinCapacity(binId: string, newCapacity: number) {
        const bin = await prisma.inventoryBin.findUnique({ where: { id: binId } });
        if (!bin) {
            throw new Error('Bin tidak ditemukan.');
        }
        if (newCapacity < bin.currentOccupancy) {
            throw new Error(
                `Kapasitas baru (${newCapacity}) tidak boleh lebih kecil dari isi saat ini (${bin.currentOccupancy}).`
            );
        }
        return await prisma.inventoryBin.update({
            where: { id: binId },
            data: { capacity: newCapacity },
        });
    }

    /**
     * Hapus bin. Hanya boleh kalau bin kosong (currentOccupancy = 0).
     */
    static async deleteBin(binId: string) {
        const bin = await prisma.inventoryBin.findUnique({ where: { id: binId } });
        if (!bin) {
            throw new Error('Bin tidak ditemukan.');
        }
        if (bin.currentOccupancy > 0) {
            throw new Error(`Bin "${bin.code}" masih berisi ${bin.currentOccupancy} item, tidak bisa dihapus.`);
        }
        return await prisma.inventoryBin.delete({ where: { id: binId } });
    }
}
