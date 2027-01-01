/** Aturan satu AWB yang membawa beberapa RMA (Issue #77). Murni, aman di client. */
import { type BoxInfo, isValidKoli, KOLI_RANGE_MESSAGE, MERGED_KOLI } from '@/constants/koli';
import { isReQcRound } from '@/lib/qc-form-name';

export interface AwbPackage {
    rmaNumber: string;
    trackingNumber: string;
}
type KoliPackage = AwbPackage & { koliCount: number };

const normalize = (code: string) => code.trim().toUpperCase();
export const isSameCode = (a: string, b: string) => normalize(a) === normalize(b);

/** Kolom kedatangan yang dibutuhkan `awbsOfItem`, untuk dipakai di query. */
export const arrivalAwbSelect = {
    id: true,
    trackingNumber: true,
    shipmentType: true,
    broughtItems: { select: { id: true, mergedIntoId: true } },
    mergeTicket: { select: { returnItemId: true, qcDoneAt: true } },
    _count: { select: { inspectionRecords: true } },
} as const;

interface ItemArrivals {
    id: string;
    arrivalId: string | null;
    returnOrder: {
        trackingNumber: string;
        shipments: {
            id: string;
            trackingNumber: string;
            shipmentType: string;
            broughtItems: { id: string; mergedIntoId: string | null }[];
            mergeTicket?: { returnItemId: string; qcDoneAt: Date | string | null | undefined } | null;
            _count?: { inspectionRecords: number };
        }[];
    };
}

/** AWB yang membawa barang ini, termasuk paket yang sudah disatukan dengannya lewat QC ulang (Issue #139). */
export function awbsOfItem({ id, arrivalId, returnOrder: { trackingNumber, shipments } }: ItemArrivals): string[] {
    const own = shipments.filter((s) => {
        if (s.id === arrivalId || s.broughtItems.some((i) => i.mergedIntoId === id)) return true;
        if (s.broughtItems.length > 0 || isReQcRound(s)) return false;
        // Paket yang baru dinilai saat disatukan tidak punya baris barang sendiri.
        if (s.mergeTicket?.qcDoneAt) return s.mergeTicket.returnItemId === id;
        // Paket susulan di data lama tercatat di barang pertama. Yang belum dinilai masih paket terpisah di QC.
        return !arrivalId && (s.shipmentType !== 'SUPPLEMENTARY' || (s._count?.inspectionRecords ?? 0) > 0);
    });
    return [...new Set([...(arrivalId ? [] : [trackingNumber]), ...own.map((s) => s.trackingNumber)])];
}

export const withAwb = <T extends { trackingNumber: string }>(items: T[], awb: string) =>
    items.filter((it) => isSameCode(it.trackingNumber, awb));

/**
 * Menyejajarkan paket dengan AWB yang sama, dan RMA satu box sesuai urutannya.
 * Kelompok AWB mengikuti kemunculan pertamanya di daftar.
 */
export function groupByAwb<T extends { trackingNumber: string; boxId?: string | null; boxIndex?: number | null }>(
    items: T[]
): T[] {
    const firstAt = new Map<string, number>();
    const rank = (key: string, i: number) => {
        if (!firstAt.has(key)) firstAt.set(key, i);
        return firstAt.get(key)!;
    };
    return items
        .map((item, i) => ({
            item,
            awb: rank(`awb:${normalize(item.trackingNumber)}`, i),
            box: item.boxId ? rank(`box:${item.boxId}`, i) : i,
        }))
        .sort((a, b) => a.awb - b.awb || a.box - b.box || (a.item.boxIndex ?? 0) - (b.item.boxIndex ?? 0))
        .map(({ item }) => item);
}

/** RMA di dalam AWB yang di-scan. Kosong bila kodenya adalah nomor RMA. */
export function rmasOfAwb(items: AwbPackage[], code: string): string[] {
    if (items.some((it) => isSameCode(it.rmaNumber, code))) return [];
    return [...new Set(withAwb(items, code).map((it) => it.rmaNumber))];
}

export const sharedAwbMessage = (awb: string, rmaNumbers: string[]) =>
    `AWB ${awb} berisi ${rmaNumbers.length} RMA (${rmaNumbers.join(', ')}). Scan Kode RMA satu per satu.`;

/** Alasan jumlah koli ditolak, atau null. `others` adalah paket lain di daftar yang sama. */
export function koliProblem(item: KoliPackage, others: KoliPackage[]): string | null {
    if (item.koliCount !== MERGED_KOLI) return isValidKoli(item.koliCount) ? null : KOLI_RANGE_MESSAGE;
    return withAwb(others, item.trackingNumber).some((it) => it.koliCount > MERGED_KOLI)
        ? null
        : `Isi koli minimal 1: belum ada box untuk AWB ${item.trackingNumber}.`;
}

/** Masalah koli pertama di seluruh daftar, atau null. */
export function findKoliProblem(items: KoliPackage[]): string | null {
    for (const item of items) {
        const problem = koliProblem(item, items);
        if (problem) return problem;
    }
    return null;
}

/**
 * Menentukan RMA mana saja yang berada dalam satu box. RMA dengan koli 0 ikut box terakhir sebelum dia
 * pada AWB yang sama, atau box pertama sesudahnya bila belum ada. `boxId` berisi kunci dari `createId`.
 */
export function assignBoxes<T extends KoliPackage>(
    items: T[],
    createId: (ownerIndex: number) => string = String
): (T & Required<BoxInfo>)[] {
    const owners = items.map((item, i) => {
        if (item.koliCount > MERGED_KOLI) return i;
        const isOwner = (o: T) => o.koliCount > MERGED_KOLI && isSameCode(o.trackingNumber, item.trackingNumber);
        const before = items.slice(0, i).findLastIndex(isOwner);
        return before >= 0 ? before : items.findIndex(isOwner);
    });
    const members = new Map<number, number[]>();
    owners.forEach((owner, i) => members.set(owner, [...(members.get(owner) ?? []), i]));
    const ids = new Map([...members].filter(([o, m]) => o >= 0 && m.length > 1).map(([o]) => [o, createId(o)]));

    return items.map((item, i) => {
        const boxId = ids.get(owners[i]) ?? null;
        const box = members.get(owners[i])!;
        return { ...item, boxId, boxIndex: boxId ? box.indexOf(i) + 1 : null, boxRmaCount: boxId ? box.length : null };
    });
}

/** Paket satu box dengan paket terpilih yang belum ikut dipilih. */
export function missingBoxmates<T extends { id: string; boxId?: string | null }>(selected: T[], candidates: T[]): T[] {
    const ids = new Set(selected.map((s) => s.id));
    const boxes = new Set(selected.map((s) => s.boxId).filter(Boolean));
    return candidates.filter((c) => c.boxId && boxes.has(c.boxId) && !ids.has(c.id));
}
