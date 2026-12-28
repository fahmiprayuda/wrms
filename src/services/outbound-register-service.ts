import { boxOrders } from '@/lib/koli';
import { prisma } from '@/lib/prisma';
import { toUtcBounds, type RegisterRange } from '@/services/inbound-register-service';

export interface OutboundRegisterRow {
    id: string;
    sentAt: Date;
    rmaNumber: string;
    awb: string;
    /** Kunci internal untuk menghitung jumlah koli, tidak ditampilkan. */
    koliCode: string;
    /** Urutan RMA dalam box, misalnya "2/3". */
    boxOrder: string;
    /** Hanya terisi di baris pertama tiap koli supaya total berat tidak dobel. */
    weightKg: number | null;
    logistics: string;
    courierName: string;
    senderName: string;
}

export interface OutboundRegisterSource {
    code: string;
    weightKg: number | null;
    manifest: { createdAt: Date; logisticsPartner: string; courierName: string; senderName: string };
    items: { rmaNumber: string; outboundAwb: string | null }[];
}

const firstRma = (koli: OutboundRegisterSource) => koli.items.map((i) => i.rmaNumber).sort()[0] ?? '';

/** Satu baris per RMA per koli, urut waktu serah terima lalu No RMA. Baris satu box selalu berurutan. */
export function buildRegisterRows(kolis: OutboundRegisterSource[]): OutboundRegisterRow[] {
    return [...kolis]
        .sort((a, b) => a.manifest.createdAt.getTime() - b.manifest.createdAt.getTime() || (firstRma(a) < firstRma(b) ? -1 : 1))
        .flatMap((koli) => {
            const byRma = new Map(koli.items.map((i) => [i.rmaNumber, i.outboundAwb ?? '']));
            return [...boxOrders([...byRma.keys()])].map(([rmaNumber, boxOrder], index) => ({
                id: `${koli.code}:${rmaNumber}`,
                sentAt: koli.manifest.createdAt,
                rmaNumber,
                awb: byRma.get(rmaNumber)!,
                koliCode: koli.code,
                boxOrder,
                weightKg: index === 0 ? koli.weightKg : null,
                logistics: koli.manifest.logisticsPartner,
                courierName: koli.manifest.courierName,
                senderName: koli.manifest.senderName,
            }));
        });
}

export class OutboundRegisterService {
    static async getRegister(range: RegisterRange): Promise<OutboundRegisterRow[]> {
        const kolis = await prisma.koli.findMany({
            where: { courierManifest: { createdAt: toUtcBounds(range) } },
            include: {
                courierManifest: { include: { handedOverBy: { select: { name: true } } } },
                items: { select: { outboundAwb: true, returnOrder: { select: { rmaNumber: true } } } },
            },
        });

        return buildRegisterRows(
            kolis.map((k) => ({
                code: k.code,
                weightKg: k.weightKg,
                manifest: {
                    createdAt: k.courierManifest!.createdAt,
                    logisticsPartner: k.courierManifest!.logisticsPartner,
                    courierName: k.courierManifest!.courierName,
                    senderName: k.courierManifest!.handedOverBy.name,
                },
                items: k.items.map((i) => ({ rmaNumber: i.returnOrder.rmaNumber, outboundAwb: i.outboundAwb })),
            }))
        );
    }
}
