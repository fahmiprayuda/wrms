import { PrismaClient, UserRole, ItemOwnership, RmaStatus, InspectionGrade, DispositionType, BinType, TradeType } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { seedMasterData } from './seed-master-data';
import { seedQcOptions } from './seed-qc-options';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting WRMS database seeding (Blibli Trade Types: TD, TC, CC)...');

  // 1. Clean existing records in dependency order
  await prisma.auditLog.deleteMany();
  await prisma.rlInstruction.deleteMany();
  await prisma.dispositionAction.deleteMany();
  await prisma.inspectionRecord.deleteMany();
  await prisma.returnShipment.deleteMany();
  await prisma.returnItem.deleteMany();
  await prisma.returnOrder.deleteMany();
  await prisma.qcHandoverManifest.deleteMany();
  await prisma.handoverManifest.deleteMany();
  await prisma.inventoryBin.deleteMany();
  await prisma.warehouseHandoverManifest.deleteMany();
  await prisma.packerHandoverManifest.deleteMany();
  await prisma.outboundHandoverManifest.deleteMany();
  await prisma.user.deleteMany();

  console.log('🧹 Cleaned existing tables.');

  // 2. Hash default password
  const hashedPassword = await bcrypt.hash('Password123!', 10);

  // 3. Seed Users
  const superAdmin = await prisma.user.create({
    data: {
      email: 'admin@wrms.id',
      name: 'Super Admin WRMS',
      password: hashedPassword,
      role: UserRole.SUPER_ADMIN,
    },
  });

  const lead = await prisma.user.create({
    data: {
      email: 'lead@wrms.id',
      name: 'Hendra Lead Warehouse',
      password: hashedPassword,
      role: UserRole.WAREHOUSE_LEAD,
    },
  });

  const inspector = await prisma.user.create({
    data: {
      email: 'qc@wrms.id',
      name: 'Dewi QC Specialist',
      password: hashedPassword,
      role: UserRole.QC_INSPECTOR,
    },
  });

  const operator = await prisma.user.create({
    data: {
      email: 'operator@wrms.id',
      name: 'Fahmi Inbound Operator',
      password: hashedPassword,
      role: UserRole.OPERATOR,
    },
  });

  await prisma.user.create({
    data: {
      email: 'rl@wrms.id',
      name: 'Rani Reverse Logistic',
      password: hashedPassword,
      role: UserRole.REVERSE_LOGISTIC,
    },
  });

  console.log('👤 Seeded 5 users (Password: Password123!).');

  // 4. Seed Inventory Bins
  const binsData = [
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

  const binsMap: Record<string, string> = {};
  for (const b of binsData) {
    const createdBin = await prisma.inventoryBin.create({ data: b });
    binsMap[b.code] = createdBin.id;
  }
  console.log(`📦 Seeded ${binsData.length} inventory bins.`);

  // 5. Seed Pre-Registered Handover Manifest (Bukti Serah Terima yang sudah selesai)
  const sampleManifest = await prisma.handoverManifest.create({
    data: {
      manifestNumber: 'MNF-20261124-001',
      logisticsPartner: 'JNE Express',
      driverName: 'Pak Supardi',
      driverPhone: '081234567890',
      vehiclePlate: 'B 9182 JNE',
      totalKoli: 3,
      totalPackages: 2,
      notes: 'Serah terima shift pagi pukul 09:30 WIB. Kondisi kardus luar baik.',
      receivedById: operator.id,
    },
  });

  // 6. Master Data Return Orders (sudah ada di database pusat Blibli)

  // Paket 1: TD (Trade Discount - 1P Blibli) - SUDAH serah terima (dari manifest di atas)
  await prisma.returnOrder.create({
    data: {
      rmaNumber: 'RMA100101',
      trackingNumber: 'JNE9928172635',
      courierName: 'JNE Express',
      senderName: 'Ahmad Rizky',
      senderContact: '081299887766',
      tradeType: TradeType.TD,
      koliCount: 1,
      status: RmaStatus.RECEIVED,
      isHandoverComplete: true,
      handoverAt: new Date(),
      handoverManifestId: sampleManifest.id,
      receivedById: operator.id,
      notes: 'Customer klaim tidak bisa nyala',
      returnItems: {
        create: [
          {
            sku: 'BLI-ELEC-001',
            productName: 'Xiaomi Smart TV A2 32 Inch HD',
            quantity: 1,
            tradeType: TradeType.TD,
            ownershipType: ItemOwnership.FIRST_PARTY,
            conditionNotes: 'Kardus original masih utuh',
            currentBinId: binsMap['BIN-IB-001'],
          },
        ],
      },
    },
  });

  // Paket 2: CC (Commission / 3P Merchant) - SUDAH serah terima
  await prisma.returnOrder.create({
    data: {
      rmaNumber: 'RMA100102',
      trackingNumber: '004288192837',
      courierName: 'SiCepat',
      senderName: 'Siti Rahmawati',
      senderContact: '085711223344',
      tradeType: TradeType.CC,
      koliCount: 2, // 2 koli
      status: RmaStatus.RECEIVED,
      isHandoverComplete: true,
      handoverAt: new Date(),
      handoverManifestId: sampleManifest.id,
      receivedById: operator.id,
      notes: 'Klaim ukuran sepatu salah kirim seller.',
      returnItems: {
        create: [
          {
            sku: 'MCH-FASH-002',
            productName: 'Ventela Public Low Black Natural (Size 41)',
            quantity: 2,
            tradeType: TradeType.CC,
            ownershipType: ItemOwnership.MERCHANT,
            merchantName: 'Ventela Official Store',
            conditionNotes: 'Sol masih bersih',
            currentBinId: binsMap['BIN-IB-001'],
          },
        ],
      },
    },
  });

  // Paket 3: TC (Trade Consignment / FBB) - BELUM SERAH TERIMA (Kurir otw / antre di gerbang)
  await prisma.returnOrder.create({
    data: {
      rmaNumber: 'RMA100103',
      trackingNumber: 'BES-JKT-88291',
      courierName: 'Blibli Express Service',
      senderName: 'Kevin Pratama',
      senderContact: '081377889900',
      tradeType: TradeType.TC,
      koliCount: 1,
      status: RmaStatus.RECEIVED,
      isHandoverComplete: false, // Belum tembak barcode serah terima!
      handoverAt: null,
      receivedById: operator.id,
      notes: 'Customer cancel saat paket di jalan.',
      returnItems: {
        create: [
          {
            sku: 'FBB-GADG-003',
            productName: 'Anker PowerCore 20000mAh Powerbank Ultra Fast',
            quantity: 2,
            tradeType: TradeType.TC,
            ownershipType: ItemOwnership.FBB,
            merchantName: 'Anker Indonesia Official',
            conditionNotes: 'Segel pabrik utuh',
            currentBinId: binsMap['BIN-IB-002'],
          },
        ],
      },
    },
  });

  // Paket 4: TD (Trade Discount) - BELUM SERAH TERIMA (J&T kurir bawa)
  await prisma.returnOrder.create({
    data: {
      rmaNumber: 'RMA100104',
      trackingNumber: 'JT-CRG-110029',
      courierName: 'J&T Express',
      senderName: 'Mega Utami',
      senderContact: '081922334455',
      tradeType: TradeType.TD,
      koliCount: 1,
      status: RmaStatus.RECEIVED,
      isHandoverComplete: false, // Menunggu tembak barcode
      handoverAt: null,
      receivedById: operator.id,
      notes: 'Klaim tabung blender baret halus.',
      returnItems: {
        create: [
          {
            sku: 'BLI-APPL-004',
            productName: 'Philips Daily Collection Blender HR2221',
            quantity: 1,
            tradeType: TradeType.TD,
            ownershipType: ItemOwnership.FIRST_PARTY,
            conditionNotes: 'Tabung mika ada baret halus',
            currentBinId: binsMap['BIN-IB-002'],
          },
        ],
      },
    },
  });

  // Paket 5: CC (3P Merchant) - BELUM SERAH TERIMA (Anteraja)
  await prisma.returnOrder.create({
    data: {
      rmaNumber: 'RMA100105',
      trackingNumber: 'ANT-99001122',
      courierName: 'Anteraja',
      senderName: 'Bambang Pamungkas',
      senderContact: '081233445566',
      tradeType: TradeType.CC,
      koliCount: 1,
      status: RmaStatus.RECEIVED,
      isHandoverComplete: false,
      handoverAt: null,
      receivedById: operator.id,
      notes: 'Kemeja flanel kebesaran.',
      returnItems: {
        create: [
          {
            sku: 'MCH-FASH-005',
            productName: 'Erigo Flannel Shirt Red Black (Size XL)',
            quantity: 1,
            tradeType: TradeType.CC,
            ownershipType: ItemOwnership.MERCHANT,
            merchantName: 'Erigo Official',
            conditionNotes: 'Tag masih menempel',
            currentBinId: binsMap['BIN-IB-001'],
          },
        ],
      },
    },
  });

  // 7. Audit Log
  await prisma.auditLog.create({
    data: {
      entityType: 'HandoverManifest',
      entityId: sampleManifest.id,
      action: 'HANDOVER_COMPLETED',
      newState: {
        manifestNumber: sampleManifest.manifestNumber,
        driver: sampleManifest.driverName,
        totalKoli: sampleManifest.totalKoli,
      },
      performedById: operator.id,
    },
  });

  await seedMasterData(prisma);
  await seedQcOptions(prisma);

  console.log('✅ Seeding completed with realistic TD, TC, and CC master data!');
}

main()
  .catch((e) => {
    console.error('❌ Error seeding database:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
