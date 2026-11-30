import { PrismaClient, TradeType, ItemOwnership } from '@prisma/client';

interface MasterSeedItem {
  sku: string;
  productName: string;
  quantity: number;
  tradeType: TradeType;
  ownershipType: ItemOwnership;
  merchantName: string | null;
}

interface MasterSeedOrder {
  rmaNumber: string;
  orderItemId: string;
  trackingNumber: string;
  courierName: string;
  senderName: string;
  senderContact: string;
  tradeType: TradeType;
  expectedKoli: number;
  returnReason: string;
  items: MasterSeedItem[];
}

const COURIERS = [
  { name: 'Blibli Express Service', prefix: 'BES-JKT-' },
  { name: 'JNE Express', prefix: 'JNE' },
  { name: 'SiCepat', prefix: '0042' },
  { name: 'J&T Express', prefix: 'JT-CRG-' },
  { name: 'Anteraja', prefix: 'ANT-' },
] as const;

const CUSTOMERS = [
  { name: 'Rizky Ramadhan', phone: '081234567801' },
  { name: 'Nadia Putri Lestari', phone: '081345678902' },
  { name: 'Dimas Prasetyo', phone: '085678901203' },
  { name: 'Sinta Dewi Anggraini', phone: '081987654304' },
  { name: 'Fajar Nugroho', phone: '081288990005' },
  { name: 'Aulia Rahma', phone: '085712345606' },
  { name: 'Bagas Kurniawan', phone: '081399887707' },
  { name: 'Citra Maharani', phone: '081566778808' },
  { name: 'Eko Wijaya', phone: '081722334409' },
  { name: 'Fitri Handayani', phone: '081844556610' },
  { name: 'Gilang Permana', phone: '081122334411' },
  { name: 'Hana Kusuma', phone: '082133445512' },
  { name: 'Irfan Hakim', phone: '082244556613' },
  { name: 'Jessica Tanuwijaya', phone: '081355667714' },
  { name: 'Kurnia Sari', phone: '085266778815' },
  { name: 'Lukman Hidayat', phone: '085377889916' },
  { name: 'Maya Puspitasari', phone: '087788990017' },
  { name: 'Naufal Azhar', phone: '087899001118' },
  { name: 'Olivia Gunawan', phone: '089600112219' },
  { name: 'Pratama Putra', phone: '089711223320' },
  { name: 'Qori Amalia', phone: '081212121221' },
  { name: 'Reza Pahlevi', phone: '081313131322' },
  { name: 'Sari Wulandari', phone: '081515151523' },
  { name: 'Taufik Hidayat', phone: '081616161624' },
  { name: 'Utami Ningrum', phone: '081717171725' },
];

const PRODUCT_CATALOG: Array<{
  sku: string;
  productName: string;
  tradeType: TradeType;
  ownershipType: ItemOwnership;
  merchantName: string | null;
  reason: string;
}> = [
  // TD (1P Blibli)
  { sku: 'BLI-ELEC-101', productName: 'Samsung Galaxy A55 5G 8/256GB Awesome Navy', tradeType: TradeType.TD, ownershipType: ItemOwnership.FIRST_PARTY, merchantName: null, reason: 'Segel dus penyok saat pengiriman' },
  { sku: 'BLI-ELEC-102', productName: 'Sony WH-1000XM5 Wireless Noise Cancelling Headphones', tradeType: TradeType.TD, ownershipType: ItemOwnership.FIRST_PARTY, merchantName: null, reason: 'Customer salah pilih warna' },
  { sku: 'BLI-ELEC-103', productName: 'LG UltraGear 24GN65R Gaming Monitor 24 Inch 144Hz', tradeType: TradeType.TD, ownershipType: ItemOwnership.FIRST_PARTY, merchantName: null, reason: 'Klaim dead pixel di sudut layar' },
  { sku: 'BLI-APPL-104', productName: 'Sharp Air Purifier FP-J30Y-B Plasmacluster', tradeType: TradeType.TD, ownershipType: ItemOwnership.FIRST_PARTY, merchantName: null, reason: 'Tombol power macet saat dicoba' },
  { sku: 'BLI-APPL-105', productName: 'Cosmos Rice Cooker CRJ-323S 1.8 Liter', tradeType: TradeType.TD, ownershipType: ItemOwnership.FIRST_PARTY, merchantName: null, reason: 'Unit tidak memanas sempurna' },
  { sku: 'BLI-GADG-106', productName: 'Apple iPad 10th Gen Wi-Fi 64GB Silver', tradeType: TradeType.TD, ownershipType: ItemOwnership.FIRST_PARTY, merchantName: null, reason: 'Customer batal beli (COD ditolak)' },
  { sku: 'BLI-APPL-107', productName: 'Philips Steam Iron GC1418/35 Setrika Uap', tradeType: TradeType.TD, ownershipType: ItemOwnership.FIRST_PARTY, merchantName: null, reason: 'Tangki air bocor halus' },
  { sku: 'BLI-ELEC-108', productName: 'Logitech MX Master 3S Wireless Mouse Graphite', tradeType: TradeType.TD, ownershipType: ItemOwnership.FIRST_PARTY, merchantName: null, reason: 'Scroll wheel terasa seret' },
  { sku: 'BLI-GROC-109', productName: 'Dyson V8 Slim Fluffy Cordless Vacuum Cleaner', tradeType: TradeType.TD, ownershipType: ItemOwnership.FIRST_PARTY, merchantName: null, reason: 'Aksesoris nozzle tidak lengkap' },
  { sku: 'BLI-ELEC-110', productName: 'ASUS Vivobook Go 14 E1404FA Ryzen 5 16/512GB', tradeType: TradeType.TD, ownershipType: ItemOwnership.FIRST_PARTY, merchantName: null, reason: 'Pengiriman gagal, alamat tidak ditemukan' },

  // TC (FBB Konsinyasi)
  { sku: 'FBB-GADG-201', productName: 'Anker Soundcore R50i True Wireless Earbuds', tradeType: TradeType.TC, ownershipType: ItemOwnership.FBB, merchantName: 'Anker Indonesia Official', reason: 'Earbud kiri tidak keluar suara' },
  { sku: 'FBB-GADG-202', productName: 'Baseus Bowie M2s ANC TWS Bluetooth 5.3', tradeType: TradeType.TC, ownershipType: ItemOwnership.FBB, merchantName: 'Baseus Official Store', reason: 'Charging case tidak mengisi daya' },
  { sku: 'FBB-BEAU-203', productName: 'Somethinc Ceramic Skin Saviour Moisturizer Gel 50ml', tradeType: TradeType.TC, ownershipType: ItemOwnership.FBB, merchantName: 'Somethinc Official', reason: 'Pump botol macet saat dibuka' },
  { sku: 'FBB-BEAU-204', productName: 'Skintific 5X Ceramide Barrier Repair Moisture Gel', tradeType: TradeType.TC, ownershipType: ItemOwnership.FBB, merchantName: 'Skintific Official Store', reason: 'Kemasan luar penyok, segel dalam aman' },
  { sku: 'FBB-HOME-205', productName: 'LocknLock Tumbler Clip 540ml Navy', tradeType: TradeType.TC, ownershipType: ItemOwnership.FBB, merchantName: 'LocknLock Official', reason: 'Salah kirim varian warna' },
  { sku: 'FBB-GADG-206', productName: 'UGREEN Nexode 65W GaN 3-Port Fast Charger', tradeType: TradeType.TC, ownershipType: ItemOwnership.FBB, merchantName: 'UGREEN Official Store', reason: 'Customer salah beli tipe colokan' },
  { sku: 'FBB-SPRT-207', productName: 'Eiger X-Tyrone 28L Daypack Black', tradeType: TradeType.TC, ownershipType: ItemOwnership.FBB, merchantName: 'Eiger Adventure Official', reason: 'Resleting saku depan tersangkut' },
  { sku: 'FBB-HOME-208', productName: 'Bolde Super Mop X-Eco Alat Pel Lantai', tradeType: TradeType.TC, ownershipType: ItemOwnership.FBB, merchantName: 'Bolde Official Store', reason: 'Gagang pel bengkok saat tiba' },
  { sku: 'FBB-GADG-209', productName: 'JBL Tune 510BT Wireless On-Ear Headphones', tradeType: TradeType.TC, ownershipType: ItemOwnership.FBB, merchantName: 'JBL Official Indonesia', reason: 'Customer tidak jadi ambil paket' },
  { sku: 'FBB-MOM-210', productName: 'Pigeon Botol Susu Wide Neck PPSU 240ml', tradeType: TradeType.TC, ownershipType: ItemOwnership.FBB, merchantName: 'Pigeon Official Store', reason: 'Ukuran dot tidak sesuai pesanan' },

  // CC (3P Merchant Marketplace)
  { sku: 'MCH-FASH-301', productName: 'Compass Gazelle Low Black White (Size 42)', tradeType: TradeType.CC, ownershipType: ItemOwnership.MERCHANT, merchantName: 'Sepatu Compass Official', reason: 'Ukuran sepatu kekecilan, tukar size' },
  { sku: 'MCH-FASH-302', productName: 'Erigo Coach Jacket Idyllic Black (Size L)', tradeType: TradeType.CC, ownershipType: ItemOwnership.MERCHANT, merchantName: 'Erigo Official', reason: 'Jahitan lengan kurang rapi' },
  { sku: 'MCH-FASH-303', productName: 'Brodo Vulcan Low Full Black (Size 43)', tradeType: TradeType.CC, ownershipType: ItemOwnership.MERCHANT, merchantName: 'Brodo Footwear', reason: 'Seller salah kirim ukuran (dikirim 41)' },
  { sku: 'MCH-AUTO-304', productName: 'KYT TT Course Full Face Helmet Matte Black (L)', tradeType: TradeType.CC, ownershipType: ItemOwnership.MERCHANT, merchantName: 'Juragan Helm Jakarta', reason: 'Visor ada goresan halus' },
  { sku: 'MCH-COMP-305', productName: 'Keychron K2 V2 Mechanical Keyboard Brown Switch', tradeType: TradeType.CC, ownershipType: ItemOwnership.MERCHANT, merchantName: 'MechKey Indonesia', reason: 'Tombol Enter tidak responsif' },
  { sku: 'MCH-FASH-306', productName: 'Roughneck 1991 Hoodie Beige (Size M)', tradeType: TradeType.CC, ownershipType: ItemOwnership.MERCHANT, merchantName: 'Roughneck 1991 Official', reason: 'Sablon belakang agak miring' },
  { sku: 'MCH-HOME-307', productName: 'IKEA Markus Kursi Kerja Kantor Vissle Dark Grey', tradeType: TradeType.CC, ownershipType: ItemOwnership.MERCHANT, merchantName: 'TitipBeli Furnitur', reason: 'Roda kaki kursi kurang 1 pcs' },
  { sku: 'MCH-ELEC-308', productName: 'Rexus Daxa M71 Pro Wireless Gaming Keyboard', tradeType: TradeType.CC, ownershipType: ItemOwnership.MERCHANT, merchantName: 'Rexus Official Store', reason: 'Dongle 2.4GHz tidak terdeteksi' },
  { sku: 'MCH-SPRT-309', productName: 'Ortuseight Jogger Catalyst Unity (Size 40)', tradeType: TradeType.CC, ownershipType: ItemOwnership.MERCHANT, merchantName: 'SportStation Nusantara', reason: 'Customer ajukan pengembalian dana' },
  { sku: 'MCH-BOOK-310', productName: 'Gramedia Paket Buku Atomic Habits + Psychology of Money', tradeType: TradeType.CC, ownershipType: ItemOwnership.MERCHANT, merchantName: 'Gramedia Official', reason: 'Sudut buku terlipat karena packing tipis' },
];

export function buildFiftyMasterOrders(): MasterSeedOrder[] {
  const orders: MasterSeedOrder[] = [];

  for (let i = 1; i <= 50; i++) {
    const seq = String(i).padStart(3, '0');
    const rmaNumber = `RMA202611${seq}`;
    const courier = COURIERS[(i - 1) % COURIERS.length];
    const trackingNumber = `${courier.prefix}${String(770010 + i * 13)}`;
    const customer = CUSTOMERS[(i - 1) % CUSTOMERS.length];
    const primaryProduct = PRODUCT_CATALOG[(i - 1) % PRODUCT_CATALOG.length];

    // Buat beberapa paket multi-item (setiap kelipatan 7) & multi-koli (setiap kelipatan 5)
    const isMultiItem = i % 7 === 0;
    const secondaryProduct = PRODUCT_CATALOG[(i + 4) % PRODUCT_CATALOG.length];
    const expectedKoli = i % 5 === 0 ? 2 : i % 11 === 0 ? 3 : 1;

    const items: MasterSeedItem[] = [
      {
        sku: primaryProduct.sku,
        productName: primaryProduct.productName,
        quantity: i % 4 === 0 ? 2 : 1,
        tradeType: primaryProduct.tradeType,
        ownershipType: primaryProduct.ownershipType,
        merchantName: primaryProduct.merchantName,
      },
    ];

    if (isMultiItem && secondaryProduct.tradeType === primaryProduct.tradeType) {
      items.push({
        sku: secondaryProduct.sku,
        productName: secondaryProduct.productName,
        quantity: 1,
        tradeType: secondaryProduct.tradeType,
        ownershipType: secondaryProduct.ownershipType,
        merchantName: secondaryProduct.merchantName,
      });
    }

    orders.push({
      rmaNumber,
      orderItemId: `20261100${seq}-990011${seq}`,
      trackingNumber,
      courierName: courier.name,
      senderName: customer.name,
      senderContact: customer.phone,
      tradeType: primaryProduct.tradeType,
      expectedKoli,
      returnReason: primaryProduct.reason,
      items,
    });
  }

  return orders;
}

export async function seedMasterData(prisma: PrismaClient) {
  const orders = buildFiftyMasterOrders();

  // Bersihkan hanya tabel dummy master data (aman, tidak menyentuh transaksi operasional)
  await prisma.masterRmaItem.deleteMany();
  await prisma.masterRmaOrder.deleteMany();

  for (let idx = 0; idx < orders.length; idx++) {
    const order = orders[idx];
    // Sebar tanggal createdAt dalam 14 hari terakhir agar filter datepicker 1 minggu bisa langsung diuji
    const daysAgo = idx % 14;
    const createdAt = new Date();
    createdAt.setDate(createdAt.getDate() - daysAgo);
    createdAt.setHours(9 + (idx % 9), (idx * 7) % 60, 0, 0);

    await prisma.masterRmaOrder.create({
      data: {
        rmaNumber: order.rmaNumber,
        orderItemId: order.orderItemId,
        trackingNumber: order.trackingNumber,
        courierName: order.courierName,
        senderName: order.senderName,
        senderContact: order.senderContact,
        tradeType: order.tradeType,
        expectedKoli: order.expectedKoli,
        returnReason: order.returnReason,
        createdAt,
        items: {
          create: order.items,
        },
      },
    });
  }

  console.log(`📚 Seeded ${orders.length} realistic dummy Master RMA Orders!`);
}

// Jalankan langsung jika dipanggil via `npx tsx prisma/seed-master-data.ts`
const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].endsWith('seed-master-data.ts');

if (isDirectRun) {
  const prisma = new PrismaClient();
  seedMasterData(prisma)
    .catch((e) => {
      console.error('❌ Error seeding master data:', e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
