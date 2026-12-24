/**
 * Seed khusus Inventory Bin (idempotent).
 *
 * Beda dengan `prisma/seed.ts`, script ini TIDAK menghapus data apa pun.
 * - Bin yang belum ada  -> dibuat.
 * - Bin yang sudah ada  -> dibiarkan (kapasitas & occupancy tidak ditimpa).
 *
 * Jalankan: npx tsx prisma/seed-bins.ts
 */
import { PrismaClient } from '@prisma/client';
import { BINS } from './bins';

const prisma = new PrismaClient();

async function main() {
    let created = 0;

    for (const bin of BINS) {
        const existing = await prisma.inventoryBin.findUnique({ where: { code: bin.code } });
        if (existing) continue;
        await prisma.inventoryBin.create({ data: bin });
        created += 1;
    }

    const total = await prisma.inventoryBin.count();
    console.log(`✅ Bin dibuat: ${created}, dilewati (sudah ada): ${BINS.length - created}, total di DB: ${total}`);
}

main()
    .catch((err) => {
        console.error('❌ Gagal seed bin:', err);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
