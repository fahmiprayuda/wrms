/** Menyusun isi surat jalan dan daftar arsipnya (Issue #49). Hanya membaca. */
import type { Prisma } from '@prisma/client';
import { boxLabel } from '@/constants/koli';
import { boxContentsSelect, groupBoxes, type Box } from '@/lib/koli';
import { originLabel, originSelect, type ItemOrigin } from '@/lib/package-content';
import { rowsByBox } from '@/lib/sc-box';
import { groupByAwb } from '@/lib/shared-awb';
import { printStatusLabel } from '@/lib/print-notification';
import { prisma } from '@/lib/prisma';
import { AWAITING_PRINT } from '@/services/surat-jalan-print-service';
import {
    SC_PACKER_NOTE,
    SURAT_JALAN_TITLES,
    countAt,
    formatKg,
    sumQty,
    type SuratJalan,
    type SuratJalanType,
} from '@/lib/surat-jalan';
import { pcsText, type QtyWithPcs } from '@/lib/units';
import {
    WarehouseHandoverService,
    scCheckerName,
    scManifestInclude,
    scManifestRows,
} from '@/services/warehouse-handover-service';

const person = { select: { name: true } } as const;
const ITEM_COLUMNS = ['No RMA', 'SKU', 'Nama Produk', 'Qty'];
/** Kolom hasil QC untuk menghitung qty dan isi saat barang diserahkan. */
const countRecords = {
    orderBy: { inspectedAt: 'desc' },
    select: { inspectedAt: true, physicalQuantity: true, pcsPerQty: true, physicalPcs: true },
} satisfies Prisma.ReturnItem$inspectionRecordsArgs;
const qtyCell = (i: QtyWithPcs) => {
    // Spasi tetap, supaya "6/12 pcs" tidak terpotong di kolom yang sempit.
    const pcs = pcsText(i)?.replace(' ', '\u00a0');
    return pcs ? `${i.quantity} (${pcs})` : i.quantity;
};
const itemCells = (rmaNumber: string, i: { sku: string; productName: string } & QtyWithPcs) => [
    rmaNumber,
    i.sku,
    i.productName,
    qtyCell(i),
];
/** No RMA beserta keterangan paket susulannya, supaya RMA yang tertulis dua kali tetap bisa dibedakan (Issue #139). */
const rmaCell = ({ rmaNumber, origin }: { rmaNumber: string; origin: string | null }) => (origin ? `${rmaNumber} (${origin})` : rmaNumber);
const rmaOf = (item: ItemOrigin & { returnOrder: { rmaNumber: string } }) =>
    rmaCell({ rmaNumber: item.returnOrder.rmaNumber, origin: originLabel(item) });
const itemTotals = (items: { quantity: number }[]) => [`${items.length} barang`, `${sumQty(items)} qty`];

interface Package {
    rmaNumber: string;
    /** No RMA seperti yang dicetak. */
    label: string;
    trackingNumber: string;
    courierName: string;
    koli: number;
    boxId: string | null;
    boxIndex: number | null;
    boxRmaCount: number | null;
}

/** Paket pada manifest Inbound: per kedatangan, ditambah data lama yang belum punya kedatangan. */
function packagesOf(manifest: {
    returnShipments: {
        shipmentType: string;
        trackingNumber: string;
        courierName: string;
        koliCount: number;
        boxId: string | null;
        boxIndex: number | null;
        boxRmaCount: number | null;
        returnOrder: { rmaNumber: string };
    }[];
    returnOrders: { rmaNumber: string; trackingNumber: string; courierName: string; koliCount: number }[];
}): Package[] {
    const fromShipments = manifest.returnShipments.map((s) => ({
        rmaNumber: s.returnOrder.rmaNumber,
        label: s.shipmentType === 'SUPPLEMENTARY' ? `${s.returnOrder.rmaNumber} (SUSULAN)` : s.returnOrder.rmaNumber,
        trackingNumber: s.trackingNumber,
        courierName: s.courierName,
        koli: s.koliCount,
        boxId: s.boxId,
        boxIndex: s.boxIndex,
        boxRmaCount: s.boxRmaCount,
    }));
    const covered = new Set(fromShipments.map((p) => p.rmaNumber));
    const legacy = manifest.returnOrders
        .filter((o) => !covered.has(o.rmaNumber))
        .map((o) => ({ rmaNumber: o.rmaNumber, label: o.rmaNumber, trackingNumber: o.trackingNumber, courierName: o.courierName, koli: o.koliCount, boxId: null, boxIndex: null, boxRmaCount: null }));
    // AWB yang sama sejajar dan RMA satu box berurutan, supaya selnya bisa digabung.
    return groupByAwb([...fromShipments, ...legacy]);
}
/** Koli satu box dihitung sekali. Bila pemilik box ada di manifest lain, tampilkan urutan RMA-nya. */
function koliCell(p: Package, packages: Package[]) {
    if (!p.boxId) return p.koli;
    const koli = packages.filter((x) => x.boxId === p.boxId).reduce((n, x) => n + x.koli, 0);
    return koli || (boxLabel({ ...p, koliCount: p.koli }) ?? 0);
}
const packageTotals = (p: Package[]) => [`${p.length} paket`, `${p.reduce((n, x) => n + x.koli, 0)} koli`];

const packageInclude = {
    returnShipments: { orderBy: [{ handoverAt: 'asc' }, { id: 'asc' }], include: { returnOrder: { select: { rmaNumber: true } } } },
    returnOrders: true,
} satisfies Prisma.HandoverManifestInclude;

async function courierInbound(id: string) {
    const m = await prisma.handoverManifest.findUnique({
        where: { id },
        include: {
            receivedBy: person,
            ...packageInclude,
            qcRejections: { where: { shipmentId: null }, include: { returnOrder: { select: { rmaNumber: true } } } },
        },
    });
    if (!m) return null;
    // Kedatangan yang kemudian dibatalkan tetap ditulis, supaya cetak ulang sama dengan yang ditandatangani kurir.
    const packages = packagesOf({ ...m, returnShipments: [...m.returnShipments, ...m.qcRejections] });
    return {
        number: m.manifestNumber,
        createdAt: m.createdAt,
        from: { role: `Kurir ${m.logisticsPartner}`, name: m.driverName },
        to: { role: 'Inbound', name: m.receivedBy.name },
        meta: [
            ['Logistik', m.logisticsPartner],
            ['Driver', [m.driverName, m.driverPhone].filter(Boolean).join(' · ')],
            ['No Polisi', m.vehiclePlate ?? '-'],
        ] as [string, string][],
        columns: ['No RMA', 'No AWB', 'Koli'],
        rows: packages.map((p) => [p.label, p.trackingNumber, koliCell(p, packages)]),
        merge: { columns: [1, 2], keys: packages.map((p) => p.boxId) },
        totals: packageTotals(packages),
        notes: m.notes,
    };
}

async function inboundQc(id: string) {
    const m = await prisma.qcHandoverManifest.findUnique({
        where: { id },
        include: { handedOverBy: person, completedBy: person, ...packageInclude },
    });
    // Isinya baru pasti setelah QC menutup serah terima.
    if (!m?.completedAt) return null;
    const packages = packagesOf(m);
    return {
        number: m.manifestNumber,
        createdAt: m.completedAt,
        from: { role: 'Inbound', name: m.handedOverBy.name },
        to: { role: 'Quality Control', name: m.completedBy?.name ?? m.receivedByQcName ?? '' },
        // Ditutup Lead karena penerima yang dipilih berhalangan.
        meta: (m.receivedByQcId && m.completedById !== m.receivedByQcId
            ? [['Ditunjuk', m.receivedByQcName ?? '-']]
            : []) as [string, string][],
        columns: ['No RMA', 'No AWB', 'Ekspedisi', 'Koli'],
        rows: packages.map((p) => [p.label, p.trackingNumber, p.courierName, koliCell(p, packages)]),
        merge: { columns: [1, 2, 3], keys: packages.map((p) => p.boxId) },
        totals: packageTotals(packages),
        notes: m.notes,
    };
}

/** Isi box yang diterima SC saat checklist, per barang. Kosong untuk manifest sebelum Issue #125. */
async function withBoxesAtChecklist<T extends { orderId: string; returnItemId: string }>(m: { manifestNumber: string }, rows: T[]) {
    const logs = await prisma.auditLog.findMany({
        where: {
            entityType: 'ReturnOrder',
            entityId: { in: rows.map((r) => r.orderId) },
            action: 'SC_VALIDATION_MATCHED',
            newState: { path: ['manifestNumber'], equals: m.manifestNumber },
        },
        select: { entityId: true, newState: true },
    });
    const states = logs.map((l) => ({ orderId: l.entityId, ...(l.newState as { returnItemId?: string; boxRmaNumbers?: string[] }) }));
    return rows.map((row) => {
        // Checklist sebelum Issue #139 mencatat per RMA, tanpa ID barang.
        const state =
            states.find((s) => s.returnItemId === row.returnItemId) ?? states.find((s) => !s.returnItemId && s.orderId === row.orderId);
        return { ...row, boxRmaNumbers: state?.boxRmaNumbers ?? [] };
    });
}

async function qcSc(id: string) {
    const [m, pending] = await Promise.all([
        prisma.warehouseHandoverManifest.findUnique({ where: { id }, include: scManifestInclude }),
        WarehouseHandoverService.getPendingChecklists(id),
    ]);
    // Barang yang diterima baru pasti setelah SC mencocokkan fisiknya.
    if (!m || pending.length > 0) return null;

    const rows = rowsByBox(await withBoxesAtChecklist(m, scManifestRows(m)));
    const boxed = rows.some((r) => r.boxOrder);
    const heldCount = rows.filter((r) => r.isFirstOfPackage && r.held).length;
    const checker = scCheckerName(m) ?? m.receivedByScName;
    return {
        number: m.manifestNumber,
        createdAt: m.scConfirmedAt ?? m.createdAt,
        from: { role: 'Quality Control', name: m.handedOverBy.name },
        to: { role: 'Stock Control', name: checker },
        meta: (checker === m.receivedByScName ? [] : [['Ditunjuk', m.receivedByScName]]) as [string, string][],
        columns: [...(boxed ? ['Isi Box'] : []), ...ITEM_COLUMNS, 'Storage', 'Notes', 'Berat Paket', 'Checklist SC'],
        rows: rows.map((r) => [
            ...(boxed ? [r.boxOrder ?? '-'] : []),
            ...itemCells(rmaCell(r), r),
            r.storage ?? '-',
            [r.notes, r.scNotes && `SC: ${r.scNotes}`].filter(Boolean).join(' · ') || '-',
            // Berat dicatat per paket, jadi hanya ditulis di baris pertamanya.
            r.isFirstOfPackage ? formatKg(r.weightKg) : '',
            r.held ? 'DITAHAN (selisih)' : 'Diterima',
        ]),
        totals: [
            ...itemTotals(rows),
            formatKg(m.totalWeightKg || null),
            ...(heldCount > 0 ? [`${heldCount} barang ditahan`] : []),
        ],
        notes: m.notes,
    };
}

/** Audit log dipakai karena tautan barang ke manifest dilepas saat barang dikembalikan ke QC. */
async function packerItemIds(manifestNumber: string, action: string) {
    const logs = await prisma.auditLog.findMany({
        where: { action, newState: { path: ['manifestNumber'], equals: manifestNumber } },
        select: { entityId: true },
    });
    return logs.map((l) => l.entityId);
}

async function packer(id: string) {
    const m = await prisma.packerHandoverManifest.findUnique({
        where: { id },
        include: { handedOverBy: person, returnItems: { select: { id: true } } },
    });
    if (!m) return null;
    const [handed, returned] = await Promise.all([
        packerItemIds(m.manifestNumber, 'HANDOVER_TO_PACKER'),
        packerItemIds(m.manifestNumber, 'PACKER_RETURNED_TO_QC'),
    ]);
    const found = await prisma.returnItem.findMany({
        where: { id: { in: [...handed, ...m.returnItems.map((i) => i.id)] } },
        include: { returnOrder: { select: { rmaNumber: true } }, arrival: originSelect.arrival, inspectionRecords: countRecords },
        orderBy: [{ returnOrder: { rmaNumber: 'asc' } }, { sku: 'asc' }],
    });
    const items = found.map((i) => ({ ...i, ...countAt(i, m.createdAt) }));
    const origin = m.notes?.startsWith(SC_PACKER_NOTE) ? 'Stock Control' : 'Quality Control';
    return {
        number: m.manifestNumber,
        createdAt: m.createdAt,
        from: { role: origin, name: m.handedOverBy.name },
        to: { role: 'Packer', name: m.receivedByPackerName ?? '' },
        meta: [['Asal', origin]] as [string, string][],
        columns: [...ITEM_COLUMNS, 'Keterangan'],
        rows: items.map((i) => [
            ...itemCells(rmaOf(i), i),
            returned.includes(i.id) ? 'Tidak diterima Packer' : '',
        ]),
        totals: itemTotals(items),
        notes: m.notes,
    };
}

/** Koli dan berat ditulis sekali per box, seperti di Inbound. Urutan RMA-nya di kolom sendiri (Issue #119). */
const BOX_COLUMNS = ['Koli', 'Berat', 'Isi Box'];
const boxCells = (box: Box<unknown>, item: { boxOrder: string }) => [1, formatKg(box.weightKg), item.boxOrder];
const boxMerge = (boxes: Box<unknown>[]) => ({ columns: [0, 1], keys: boxes.flatMap((b) => b.items.map(() => b.code)) });
const boxTotals = (boxes: Box<unknown>[]) => [
    `${boxes.length} koli`,
    formatKg(boxes.reduce((n, b) => n + (b.weightKg ?? 0), 0)),
];

async function packerOutbound(id: string) {
    const m = await prisma.outboundHandoverManifest.findUnique({
        where: { id },
        include: {
            handedOverBy: person,
            returnItems: {
                include: { returnOrder: { select: { rmaNumber: true } }, arrival: originSelect.arrival, koli: boxContentsSelect, inspectionRecords: countRecords },
                orderBy: [{ returnOrder: { rmaNumber: 'asc' } }, { sku: 'asc' }],
            },
        },
    });
    if (!m) return null;
    const items = m.returnItems.map((i) => ({ ...i, ...countAt(i, m.createdAt) }));
    const boxes = groupBoxes(items);
    return {
        number: m.manifestNumber,
        createdAt: m.createdAt,
        from: { role: 'Packer', name: m.handedOverBy.name },
        to: { role: 'Outbound', name: m.receivedByOutboundName ?? '' },
        meta: [] as [string, string][],
        columns: [...BOX_COLUMNS, ...ITEM_COLUMNS],
        rows: boxes.flatMap((b) => b.items.map((i) => [...boxCells(b, i), ...itemCells(rmaOf(i), i)])),
        merge: boxMerge(boxes),
        totals: [...boxTotals(boxes), ...itemTotals(items)],
        notes: m.notes,
    };
}

async function outboundCourier(id: string) {
    const m = await prisma.courierHandoverManifest.findUnique({
        where: { id },
        include: { handedOverBy: person },
    });
    if (!m) return null;
    const found = await prisma.returnItem.findMany({
        where: { koli: { courierManifestId: m.id } },
        include: { returnOrder: { select: { rmaNumber: true } }, arrival: originSelect.arrival, koli: boxContentsSelect, inspectionRecords: countRecords },
        orderBy: [{ returnOrder: { rmaNumber: 'asc' } }, { sku: 'asc' }],
    });
    const items = found.map((i) => ({ ...i, ...countAt(i, m.createdAt) }));
    const boxes = groupBoxes(items);
    return {
        number: m.manifestNumber,
        createdAt: m.createdAt,
        from: { role: 'Outbound', name: m.handedOverBy.name },
        to: { role: `Kurir ${m.logisticsPartner}`, name: m.courierName },
        meta: [
            ['Logistik', m.logisticsPartner],
            ['Kurir / Penerima', m.courierName],
        ] as [string, string][],
        columns: [...BOX_COLUMNS, 'No AWB', ...ITEM_COLUMNS],
        rows: boxes.flatMap((b) =>
            b.items.map((i) => [...boxCells(b, i), i.outboundAwb ?? '-', ...itemCells(rmaOf(i), i)])
        ),
        merge: boxMerge(boxes),
        totals: [...boxTotals(boxes), ...itemTotals(items)],
        notes: null,
    };
}

async function reQc(id: string) {
    const tickets = {
        orderBy: { ticketNumber: 'asc' as const },
        include: {
            returnItem: {
                include: {
                    returnOrder: { select: { rmaNumber: true } },
                    arrival: originSelect.arrival,
                    inspectionRecords: { orderBy: { inspectedAt: 'desc' as const } },
                },
            },
        },
    };
    const m = await prisma.reQcManifest.findUnique({
        where: { id },
        include: { handedOverBy: person, receivedBy: person, sentTickets: tickets, returnedTickets: tickets },
    });
    if (!m) return null;
    const toQc = m.direction === 'SC_TO_QC';
    const list = (toQc ? m.sentTickets : m.returnedTickets).map(({ returnItem, ...ticket }) => {
        const result = returnItem.inspectionRecords.find((r) => r.inspectedAt <= m.createdAt);
        return { ...ticket, result, item: { ...returnItem, ...countAt(returnItem, m.createdAt) } };
    });
    const [from, to] = toQc ? ['Stock Control', 'Quality Control'] : ['Quality Control', 'Stock Control'];
    return {
        title: `QC ULANG: ${from.toUpperCase()} KE ${to.toUpperCase()}`,
        number: m.manifestNumber,
        createdAt: m.createdAt,
        from: { role: from, name: m.handedOverBy.name },
        to: { role: to, name: m.receivedBy.name },
        meta: [] as [string, string][],
        columns: ['No Tiket', ...ITEM_COLUMNS, toQc ? 'Alasan' : 'Hasil QC'],
        rows: list.map(({ item, result, ...t }) => {
            return [
                t.ticketNumber,
                ...itemCells(rmaOf(item), item),
                toQc
                    ? (t.reason ?? '')
                    : [result?.grade.replace('_', ' '), result?.qcCategoryLabel, result?.qcActionLabel].filter(Boolean).join(' · '),
            ];
        }),
        totals: itemTotals(list.map((t) => t.item)),
        notes: m.notes,
    };
}

const builders = {
    'kurir-inbound': courierInbound,
    'inbound-qc': inboundQc,
    'qc-sc': qcSc,
    packer,
    'packer-outbound': packerOutbound,
    'outbound-kurir': outboundCourier,
    'qc-ulang': reQc,
};

export interface ManifestEntry {
    id: string;
    type: SuratJalanType;
    number: string;
    createdAt: Date;
    from: string;
    to: string;
    summary: string;
    /** Semua kata kunci pencarian: nomor, nama, RMA, AWB, dan nomor PKG yang tercetak di surat jalan lama. */
    keywords: string;
    /** Alasan belum bisa dicetak. */
    pendingLabel: string | null;
    /** Status cetak pertama, hanya untuk Inbound → QC. */
    printLabel: string | null;
}

const HISTORY_LIMIT = 300;
const recent = { orderBy: { createdAt: 'desc' as const }, take: HISTORY_LIMIT };
const rma = { select: { rmaNumber: true } } as const;

function entry(
    type: SuratJalanType,
    m: { id: string; manifestNumber: string; createdAt: Date },
    from: string,
    to: string,
    summary: string,
    keywords: (string | null | undefined)[]
): ManifestEntry {
    return {
        id: m.id,
        type,
        number: m.manifestNumber,
        createdAt: m.createdAt,
        from,
        to,
        summary,
        keywords: [m.manifestNumber, from, to, ...keywords].filter(Boolean).join(' ').toLowerCase(),
        pendingLabel: null,
        printLabel: null,
    };
}

export class SuratJalanService {
    /** Manifest yang serah terimanya belum selesai, jadi belum bisa dicetak. */
    static async getPending(type: SuratJalanType, id: string): Promise<{ number: string; message: string } | null> {
        if (type === 'inbound-qc') {
            const m = await prisma.qcHandoverManifest.findUnique({ where: { id }, select: { manifestNumber: true, completedAt: true } });
            return m && !m.completedAt
                ? { number: m.manifestNumber, message: 'Surat jalan bisa dicetak setelah petugas QC menekan Selesai Terima.' }
                : null;
        }
        if (type === 'qc-sc') {
            const [m] = await WarehouseHandoverService.getPendingChecklists(id);
            return m ? { number: m.manifestNumber, message: 'Menunggu Checklist SC. Surat jalan bisa dicetak setelah checklist selesai.' } : null;
        }
        return null;
    }

    static async get(type: SuratJalanType, id: string): Promise<SuratJalan | null> {
        const doc = await builders[type](id);
        return doc ? { title: SURAT_JALAN_TITLES[type], ...doc } : null;
    }

    static async history(): Promise<ManifestEntry[]> {
        const packages = {
            returnShipments: { select: { trackingNumber: true, returnOrder: rma } },
            returnOrders: { select: { rmaNumber: true, trackingNumber: true } },
        };
        const packageWords = (m: {
            returnShipments: { trackingNumber: string; returnOrder: { rmaNumber: string } }[];
            returnOrders: { rmaNumber: string; trackingNumber: string }[];
        }) => [
            ...m.returnShipments.flatMap((s) => [s.returnOrder.rmaNumber, s.trackingNumber]),
            ...m.returnOrders.flatMap((o) => [o.rmaNumber, o.trackingNumber]),
        ];
        const items = { select: { returnOrder: rma } };
        const ticketRma = { select: { returnItem: { select: { returnOrder: rma } } } };

        const inboundInclude = { handedOverBy: person, completedBy: person, printedBy: person, ...packages };
        const [courier, recentInbound, unprinted, sc, scPending, toPacker, outbound, toCourier, reqc] = await Promise.all([
            prisma.handoverManifest.findMany({ ...recent, include: { receivedBy: person, ...packages } }),
            prisma.qcHandoverManifest.findMany({ ...recent, include: inboundInclude }),
            prisma.qcHandoverManifest.findMany({ where: AWAITING_PRINT, orderBy: { createdAt: 'desc' }, include: inboundInclude }),
            prisma.warehouseHandoverManifest.findMany({
                ...recent,
                include: {
                    handedOverBy: person,
                    returnShipments: { select: { ...packages.returnShipments.select, scValidatedBy: person } },
                    returnOrders: { select: { ...packages.returnOrders.select, scValidatedBy: person } },
                },
            }),
            WarehouseHandoverService.getPendingChecklists(),
            prisma.packerHandoverManifest.findMany({ ...recent, include: { handedOverBy: person } }),
            prisma.outboundHandoverManifest.findMany({ ...recent, include: { handedOverBy: person, returnItems: { select: { ...items.select, packageCode: true } } } }),
            prisma.courierHandoverManifest.findMany({
                ...recent,
                include: {
                    handedOverBy: person,
                    kolis: { select: { code: true, items: { select: { outboundAwb: true, returnOrder: rma } } } },
                },
            }),
            prisma.reQcManifest.findMany({
                ...recent,
                include: { handedOverBy: person, receivedBy: person, sentTickets: ticketRma, returnedTickets: ticketRma },
            }),
        ]);

        // Barang yang dikembalikan ke QC sudah lepas dari manifest, jadi RMA diambil dari audit log.
        const logs = toPacker.length
            ? await prisma.auditLog.findMany({
                  where: { action: 'HANDOVER_TO_PACKER', createdAt: { gte: toPacker[toPacker.length - 1].createdAt } },
                  select: { entityId: true, newState: true },
              })
            : [];
        const packerItems = await prisma.returnItem.findMany({
            where: { id: { in: logs.map((l) => l.entityId) } },
            select: { id: true, returnOrder: rma },
        });
        const rmaByItem = new Map(packerItems.map((i) => [i.id, i.returnOrder.rmaNumber]));
        const rmasByManifest = new Map<string, string[]>();
        for (const log of logs) {
            const number = (log.newState as { manifestNumber?: string } | null)?.manifestNumber;
            const value = rmaByItem.get(log.entityId);
            if (number && value) rmasByManifest.set(number, [...(rmasByManifest.get(number) ?? []), value]);
        }

        const scPendingIds = new Set(scPending.map((m) => m.id));
        // Yang belum dicetak selalu ikut walaupun sudah lama (Issue #117).
        const inbound = [...new Map([...recentInbound, ...unprinted].map((m) => [m.id, m])).values()];

        return [
            ...courier.map((m) =>
                entry('kurir-inbound', m, `${m.driverName} (${m.logisticsPartner})`, m.receivedBy.name, `${m.totalPackages} paket · ${m.totalKoli} koli`, [m.vehiclePlate, ...packageWords(m)])
            ),
            ...inbound.map((m) => ({
                ...entry('inbound-qc', m, m.handedOverBy.name, m.completedBy?.name ?? m.receivedByQcName ?? '-', `${m.totalPackages} paket · ${m.totalKoli} koli`, [m.notes, ...packageWords(m)]),
                pendingLabel: m.completedAt ? null : 'Menunggu Selesai Terima',
                printLabel: printStatusLabel(m),
            })),
            ...sc.map((m) => ({
                ...entry('qc-sc', m, m.handedOverBy.name, scCheckerName(m) ?? m.receivedByScName, `${m.totalPackages} paket · ${formatKg(m.totalWeightKg || null)}`, packageWords(m)),
                pendingLabel: scPendingIds.has(m.id) ? 'Menunggu Checklist SC' : null,
            })),
            ...toPacker.map((m) =>
                entry('packer', m, m.handedOverBy.name, m.receivedByPackerName ?? '-', `${m.totalItems} barang`, rmasByManifest.get(m.manifestNumber) ?? [])
            ),
            ...outbound.map((m) =>
                entry('packer-outbound', m, m.handedOverBy.name, m.receivedByOutboundName ?? '-', `${m.totalPackages} koli · ${m.totalItems} barang`, m.returnItems.flatMap((i) => [i.returnOrder.rmaNumber, i.packageCode]))
            ),
            ...toCourier.map((m) =>
                entry('outbound-kurir', m, m.handedOverBy.name, `${m.courierName} (${m.logisticsPartner})`, `${m.kolis.length} koli`, m.kolis.flatMap((k) => [k.code, ...k.items.flatMap((i) => [i.returnOrder.rmaNumber, i.outboundAwb])]))
            ),
            ...reqc.map((m) => {
                const list = m.direction === 'SC_TO_QC' ? m.sentTickets : m.returnedTickets;
                const direction = m.direction === 'SC_TO_QC' ? 'SC → QC' : 'QC → SC';
                return entry('qc-ulang', m, m.handedOverBy.name, m.receivedBy.name, `${direction} · ${list.length} barang`, list.map((t) => t.returnItem.returnOrder.rmaNumber));
            }),
        ];
    }
}
