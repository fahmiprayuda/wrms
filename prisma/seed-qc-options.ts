import { PrismaClient, QcOptionType, BinType } from '@prisma/client';

export const DEFAULT_QC_OPTIONS: Array<{
  optionType: QcOptionType;
  code: string;
  label: string;
  description: string;
  defaultBinType: BinType | null;
  sortOrder: number;
}> = [
    // ─── Kategori Hasil QC ───
    {
      optionType: QcOptionType.CATEGORY,
      code: 'NOT_MATCH',
      label: 'Notmatch',
      description: 'Barang aktual tidak sesuai dengan yang dipesan',
      defaultBinType: BinType.NOT_MATCH,
      sortOrder: 1,
    },
    {
      optionType: QcOptionType.CATEGORY,
      code: 'KEEP_LOG',
      label: 'Keep Log',
      description: 'Barang damage — arah keputusan klaim logistik / destroy',
      defaultBinType: BinType.KEEP_LOG,
      sortOrder: 2,
    },
    {
      optionType: QcOptionType.CATEGORY,
      code: 'KEEP_WH',
      label: 'Keep WH',
      description: 'Barang milik gudang & akan dikembalikan ke WH',
      defaultBinType: BinType.KEEP_WH,
      sortOrder: 3,
    },
    {
      optionType: QcOptionType.CATEGORY,
      code: 'KEEP_PO',
      label: 'Keep PO',
      description: 'Produk merchant / PO seller — DIAM di storage dulu, baru keluar kalau ada request penurunan dari RL (bukan ship-out langsung)',
      defaultBinType: BinType.KEEP_PO,
      sortOrder: 4,
    },

    // ─── Action Tindak Lanjut Barang ───
    {
      optionType: QcOptionType.ACTION,
      code: 'RETURN_TO_WH',
      label: 'Kembali ke Gudang',
      description: 'Dikembalikan ke stok gudang utama (WH)',
      defaultBinType: BinType.RESTOCK,
      sortOrder: 1,
    },
    {
      optionType: QcOptionType.ACTION,
      code: 'RETURN_TO_MP',
      label: 'Kembali ke MP',
      description: 'Dikembalikan ke Merchant / Marketplace (MP)',
      defaultBinType: BinType.OUTBOUND_STAGING,
      sortOrder: 2,
    },
    {
      optionType: QcOptionType.ACTION,
      code: 'RETURN_TO_CUSTOMER',
      label: 'Kembali ke Customer',
      description: 'Dikirim kembali ke customer',
      defaultBinType: BinType.OUTBOUND_STAGING,
      sortOrder: 3,
    },
    {
      optionType: QcOptionType.ACTION,
      code: 'SEND_TO_SC',
      label: 'Ke Service Center',
      description: 'Dijadwalkan perbaikan ke Service Center',
      defaultBinType: BinType.QUARANTINE,
      sortOrder: 4,
    },
    {
      optionType: QcOptionType.ACTION,
      code: 'CLAIM_LOGISTICS',
      label: 'Klaim (Logistik / Insurance)',
      description: 'Proses klaim kerusakan ke pihak logistik atau asuransi',
      defaultBinType: BinType.QUARANTINE,
      sortOrder: 5,
    },
    {
      optionType: QcOptionType.ACTION,
      code: 'DESTROY_SCRAP',
      label: 'Destroy / Scrap',
      description: 'Dimusnahkan (umumnya untuk consumer goods rusak / expired)',
      defaultBinType: BinType.SCRAP,
      sortOrder: 6,
    },
  ];

export async function seedQcOptions(prisma: PrismaClient) {
  for (const opt of DEFAULT_QC_OPTIONS) {
    await prisma.qcConfigOption.upsert({
      where: {
        optionType_code: {
          optionType: opt.optionType,
          code: opt.code,
        },
      },
      update: {},
      create: opt,
    });
  }
  console.log(`🏷️  Seeded ${DEFAULT_QC_OPTIONS.length} default QC Categories & Actions!`);
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].endsWith('seed-qc-options.ts');

if (isDirectRun) {
  const prisma = new PrismaClient();
  seedQcOptions(prisma)
    .catch((e) => {
      console.error('❌ Error seeding QC options:', e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
