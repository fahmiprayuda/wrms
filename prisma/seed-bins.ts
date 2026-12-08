/**
 * Seed khusus Inventory Bin (idempotent).
 *
 * Beda dengan `prisma/seed.ts`, script ini TIDAK menghapus data apa pun.
 * - Bin yang belum ada  -> dibuat.
 * - Bin yang sudah ada  -> dibiarkan (kapasitas & occupancy tidak ditimpa).
 *
 * Jalankan: npx tsx prisma/seed-bins.ts
 */
import { PrismaClient, BinType } from '@prisma/client';

const prisma = new PrismaClient();

const BINS = [
    { code: 'BIN-IB-001', label: 'Inbound Staging Bay 1', binType: BinType.INBOUND_STAGING, capacity: 50 },
    { code: 'BIN-IB-002', label: 'Inbound Staging Bay 2', binType: BinType.INBOUND_STAGING, capacity: 50 },
    { code: 'BIN-QC-001', label: 'QC Workbench Station A', binType: BinType.QC_AREA, capacity: 20 },
    { code: 'BIN-QC-002', label: 'QC Workbench Station B', binType: BinType.QC_AREA, capacity: 20 },
    { code: 'BIN-RS-001', label: 'Main Restock Aisle 01', binType: BinType.RESTOCK, capacity: 100 },
    { code: 'BIN-RS-002', label: 'Main Restock Aisle 02', binType: BinType.RESTOCK, capacity: 100 },
    { code: 'BIN-CL-001', label: 'Clearance & Bazaar Rack', binType: BinType.CLEARANCE, capacity: 60 },
    { code: 'BIN-QR-001', label: 'Quarantine Dispute Cage', binType: BinType.QUARANTINE, capacity: 30 },
    { code: 'BIN-SC-001', label: 'Scrap & Disposal Bin', binType: BinType.SCRAP, capacity: 40 },
    { code: 'BIN-MR-001', label: 'Merchant Return Dispatch Bay', binType: BinType.MERCHANT_RETURN, capacity: 50 },
    { code: 'BIN-OS-001', label: 'Outbound Packing Staging', binType: BinType.OUTBOUND_STAGING, capacity: 80 },
];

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
