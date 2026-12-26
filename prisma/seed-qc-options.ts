import { PrismaClient, QcOptionType, BinType } from '@prisma/client';

export const DEFAULT_QC_OPTIONS: Array<{
  optionType: QcOptionType;
  code: string;
  label: string;
  description: string;
  defaultBinType: BinType | null;
  sortOrder: number;
}> = [
    // ─── Storage untuk barang yang disimpan ───
    {
      optionType: QcOptionType.CATEGORY,
      code: 'NOT_MATCH',
      label: 'Notmatch',
      description: 'Tidak sesuai pesanan: qty kurang/lebih, beda ukuran, beda warna',
      defaultBinType: BinType.NOT_MATCH,
      sortOrder: 1,
    },
    {
      optionType: QcOptionType.CATEGORY,
      code: 'KEEP_LOG',
      label: 'Keep Log',
      description: 'Barang rusak, CG maupun NCG',
      defaultBinType: BinType.KEEP_LOG,
      sortOrder: 2,
    },
    {
      optionType: QcOptionType.CATEGORY,
      code: 'KEEP_WH',
      label: 'Keep WH',
      description: 'Barang milik WH, akan dikembalikan ke WH',
      defaultBinType: BinType.KEEP_WH,
      sortOrder: 3,
    },
    {
      optionType: QcOptionType.CATEGORY,
      code: 'KEEP_PO',
      label: 'Keep PO',
      description: 'Barang merchant yang masih bagus',
      defaultBinType: BinType.KEEP_PO,
      sortOrder: 4,
    },
    {
      optionType: QcOptionType.CATEGORY,
      code: 'BKP',
      label: 'BKP',
      description: 'Barang kembali pulang: sudah dikirim ke merchant/customer lalu balik lagi',
      defaultBinType: BinType.BKP,
      sortOrder: 5,
    },
    {
      optionType: QcOptionType.CATEGORY,
      code: 'MP_INTERNATIONAL',
      label: 'MP International',
      description: 'Dikumpulkan dulu sampai dijadwalkan RL',
      defaultBinType: BinType.MP_INTERNATIONAL,
      sortOrder: 6,
    },

    // ─── Langsung ke Packer. Tindak lanjut lainnya lewat tiket RL (Issue #89). ───
    {
      optionType: QcOptionType.ACTION,
      code: 'RETURN_TO_MP',
      label: 'Send MP',
      description: 'Dikirim ke Merchant / Marketplace (MP)',
      defaultBinType: BinType.OUTBOUND_STAGING,
      sortOrder: 1,
    },
    {
      optionType: QcOptionType.ACTION,
      code: 'RETURN_TO_CUSTOMER',
      label: 'Send Cust',
      description: 'Dikirim kembali ke customer',
      defaultBinType: BinType.OUTBOUND_STAGING,
      sortOrder: 2,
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
  console.log(`🏷️  Seeded ${DEFAULT_QC_OPTIONS.length} default QC storages & ship-out actions!`);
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
