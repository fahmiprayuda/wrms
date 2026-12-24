/**
 * Rapikan data lama: barang yang sudah diserahkan ke QC tetapi masih tercatat di bin staging inbound
 * (Issue #51). Idempoten.
 *
 *   npx tsx prisma/release-inbound-staging.ts          # hanya menampilkan jumlahnya
 *   npx tsx prisma/release-inbound-staging.ts --apply  # melepas bin + mencatat audit log
 */
import { prisma } from '../src/lib/prisma';
import { releaseInboundStagingWithinTx } from '../src/services/storage-service';

const stale = {
    OR: [{ returnOrder: { qcHandoverAt: { not: null } } }, { currentGrade: { not: null } }],
    // Barang pengganti mengikuti kedatangannya sendiri; yang belum diserahkan ke QC jangan dilepas.
    previousItemId: null,
};

async function main() {
    const items = await prisma.returnItem.findMany({
        where: { ...stale, outboundReleasedAt: null, currentBin: { is: { binType: 'INBOUND_STAGING' } } },
        select: {
            id: true,
            quantity: true,
            currentBin: { select: { code: true } },
            returnOrder: { select: { rmaNumber: true, qcHandoverById: true, receivedById: true } },
        },
    });
    for (const i of items) console.log(`${i.returnOrder.rmaNumber}  ${i.currentBin?.code}  ${i.quantity} pcs`);

    if (!process.argv.includes('--apply')) {
        console.log(`${items.length} barang akan dilepas. Jalankan dengan --apply untuk menerapkan.`);
        return;
    }

    let released = 0;
    for (const i of items) {
        const actor = i.returnOrder.qcHandoverById ?? i.returnOrder.receivedById;
        released += await prisma.$transaction((tx) => releaseInboundStagingWithinTx(tx, { id: i.id }, actor));
    }
    console.log(`${released} barang dilepas dari bin staging inbound.`);
}

main()
    .catch((err) => {
        console.error(err);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
