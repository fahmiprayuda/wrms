/** Satu hasil QC ulang berlaku juga untuk paket susulan yang diperiksa bersamanya (Issue #135). Murni, aman di client. */
import { isPackageMissing } from '@/lib/investigation';
import { isReQcRound, type ArrivalRef } from '@/lib/qc-form-name';
import { ACTIVE_INSTRUCTION_STATUSES, type InstructionStatus } from '@/lib/rl-instruction';

type Time = Date | string | null | undefined;

export interface CoverageShipment extends ArrivalRef {
    id: string;
    qcReceivedAt?: Time;
    rlInstruction?: { returnItemId: string; qcDoneAt?: Time } | null;
    investigations?: { status: string; openedAt?: Time; resolvedAt?: Time }[];
    _count?: { inspectionRecords: number };
}

interface LinkedItem {
    id: string;
    previousItemId?: string | null;
}

export interface CoverageOrder<S extends CoverageShipment = CoverageShipment> {
    shipments: S[];
    returnItems: LinkedItem[];
}

const timeOf = (value: Time) => (value ? new Date(value).getTime() : null);

/** Barang ini beserta baris lamanya. Barang yang keluar lalu datang lagi mendapat baris baru. */
function itemLine(items: LinkedItem[], itemId: string): Set<string> {
    const line = new Set<string>();
    for (let id: string | null | undefined = itemId; id && !line.has(id); id = items.find((i) => i.id === id)?.previousItemId) {
        line.add(id);
    }
    return line;
}

/** Paketnya sedang dicari pada waktu itu, jadi tidak mungkin ikut diperiksa. */
const wasSearched = (shipment: CoverageShipment, at: number) =>
    (shipment.investigations ?? []).some((c) => (timeOf(c.openedAt) ?? 0) <= at && (timeOf(c.resolvedAt) ?? Infinity) > at);

/**
 * Putaran QC ulang yang hasilnya berlaku untuk paket susulan ini, atau null. Berlaku bila susulannya sudah di-scan
 * terima QC saat hasil itu pertama kali disimpan. Padanan SQL-nya `coveredAtSql`.
 */
export function coveringRound<S extends CoverageShipment>(
    arrival: CoverageShipment,
    order: CoverageOrder<S>,
    itemId: string
): S | null {
    const receivedAt = timeOf(arrival.qcReceivedAt);
    if (arrival.shipmentType !== 'SUPPLEMENTARY' || receivedAt === null) return null;
    const line = itemLine(order.returnItems, itemId);
    const doneAt = (round: S) => timeOf(round.rlInstruction?.qcDoneAt);
    return (
        order.shipments
            .filter((round) => {
                const at = doneAt(round);
                return isReQcRound(round) && at !== null && receivedAt <= at && line.has(round.rlInstruction!.returnItemId) && !wasSearched(arrival, at);
            })
            .sort((a, b) => doneAt(a)! - doneAt(b)!)[0] ?? null
    );
}

/** Paket susulan yang diperiksa bersama putaran ini: yang sudah tercakup, atau yang akan tercakup bila hasilnya disimpan sekarang. */
export function arrivalsOfRound<S extends CoverageShipment>(round: CoverageShipment, order: CoverageOrder<S>): S[] {
    const itemId = round.rlInstruction?.returnItemId;
    if (!isReQcRound(round) || !itemId) return [];
    const done = Boolean(round.rlInstruction?.qcDoneAt);
    return order.shipments.filter((s) => {
        if (s.shipmentType !== 'SUPPLEMENTARY' || !s.qcReceivedAt || (s._count?.inspectionRecords ?? 0) > 0) return false;
        const covering = coveringRound(s, order, itemId);
        return done ? covering?.id === round.id : covering === null && !isPackageMissing(s);
    });
}

export interface ReQcTicketRef {
    ticketNumber: string;
    status: InstructionStatus;
    sentToQcAt: Time;
}

/** Tiket QC ulang yang masih berjalan. `instructions` urut dari yang terbaru. */
const activeTicket = (item: { instructions?: ReQcTicketRef[] } | null | undefined) =>
    item?.instructions?.find((t) => ACTIVE_INSTRUCTION_STATUSES.includes(t.status)) ?? null;

/** Alasan form barang ini harus menunggu, atau null. Setelah barangnya di QC, yang diisi adalah form QC ulangnya. */
export function reQcWait(item: { instructions?: ReQcTicketRef[] } | null | undefined): string | null {
    const ticket = activeTicket(item);
    if (!ticket) return null;
    return ticket.sentToQcAt
        ? `Diperiksa bersama barang pertama di form QC Ulang (${ticket.ticketNumber}).`
        : `Menunggu barang pertama dari SC (${ticket.ticketNumber}).`;
}
