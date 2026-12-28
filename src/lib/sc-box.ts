/** RMA yang masih satu box fisik di Stock Control (Issue #123). Murni, dipakai server dan client. */
import { z } from 'zod';
import { boxOrders, koliMixReason, type KoliInstruction } from '@/lib/koli';
import { INSTRUCTION_TYPE_LABELS, type InstructionStatus } from '@/lib/rl-instruction';

export interface ScBox {
    /** Kunci internal, tidak untuk ditampilkan. */
    id: string;
    rmaNumbers: string[];
}

interface Boxed {
    box: ScBox | null;
}

const uniqueRmas = (items: { rmaNumber: string }[]) => [...boxOrders(items.map((i) => i.rmaNumber)).keys()];
const rmaList = (items: { rmaNumber: string }[]) => uniqueRmas(items).join(', ');

/** Kelompokkan barang per box. Box yang berisi satu RMA bukan box bersama, jadi tidak ikut. */
export function boxesOf(items: { rmaNumber: string; boxId: string | null }[]): Map<string, ScBox> {
    const groups = new Map<string, { rmaNumber: string }[]>();
    for (const item of items) {
        if (item.boxId) groups.set(item.boxId, [...(groups.get(item.boxId) ?? []), item]);
    }
    const boxes = [...groups].map(([id, members]) => ({ id, rmaNumbers: uniqueRmas(members) }));
    return new Map(boxes.filter((b) => b.rmaNumbers.length > 1).map((b) => [b.id, b]));
}

/** Urutan RMA dalam box, misalnya "1/3". */
export const boxOrderOf = (box: ScBox, rmaNumber: string) => boxOrders(box.rmaNumbers).get(rmaNumber) ?? '-';
export const boxmatesOf = (box: ScBox, rmaNumber: string) => box.rmaNumbers.filter((r) => r !== rmaNumber);

/**
 * Baris dokumen dengan RMA satu box berurutan, di tempat RMA pertamanya (Issue #125).
 * `boxes` berisi No RMA per box. `boxOrder` kosong bila RMA-nya tidak satu box dengan yang lain.
 */
export function rowsByBox<T extends { rmaNumber: string }>(rows: T[], boxes: string[][]): (T & { boxOrder: string | null })[] {
    const boxOf = new Map(boxes.filter((b) => b.length > 1).flatMap((b) => b.map((rma) => [rma, boxOrders(b)] as const)));
    const written = new Set<string>();
    return rows.flatMap(({ rmaNumber }) => {
        if (written.has(rmaNumber)) return [];
        const contents: Iterable<[string, string | null]> = boxOf.get(rmaNumber) ?? [[rmaNumber, null]];
        return [...contents].flatMap(([rma, boxOrder]) => {
            written.add(rma);
            return rows.filter((r) => r.rmaNumber === rma).map((r) => ({ ...r, boxOrder }));
        });
    });
}

/** Barang terpilih beserta isi box-nya yang lain, dengan urutan `all`. */
export function withBoxmates<T extends Boxed>(selected: T[], all: T[]): T[] {
    const ids = new Set(selected.flatMap((s) => s.box?.id ?? []));
    return all.filter((i) => selected.includes(i) || (i.box !== null && ids.has(i.box.id)));
}

export interface BoxTicket extends KoliInstruction {
    status: InstructionStatus;
    /** Bin tujuan relokasi. */
    binCode: string | null;
}

/** Satu barang di dalam box beserta tiket aktifnya. */
export interface BoxMember {
    itemId: string;
    rmaNumber: string;
    ticket: BoxTicket | null;
}

const SPLIT_HINT = 'Kalau hanya sebagian yang mau diproses, buat QC Ulang untuk seluruh isi box supaya dipisah QC.';

/** Alasan instruksi RL untuk satu box tidak bisa dijalankan bersama, atau null. Box tanpa tiket tidak bermasalah. */
export function boxTicketProblem(members: BoxMember[]): string | null {
    if (uniqueRmas(members).length < 2) return null;
    const ticketed = members.flatMap(({ rmaNumber, ticket }) => (ticket ? [{ rmaNumber, ticket }] : []));
    if (ticketed.length === 0) return null;

    const missing = members.filter((m) => !m.ticket);
    if (missing.length > 0) {
        return `${rmaList(ticketed)} satu box dengan ${rmaList(missing)} yang belum punya instruksi. ${SPLIT_HINT}`;
    }

    const types = [...new Set(ticketed.map((m) => m.ticket.type))];
    if (types.length > 1) {
        const labels = types.map((t) => INSTRUCTION_TYPE_LABELS[t]).sort().join(', ');
        return `${rmaList(members)} satu box, tetapi jenis instruksinya berbeda: ${labels}. ${SPLIT_HINT}`;
    }
    if (types[0] === 'RE_QC') return null;
    if (types[0] === 'RELOCATION') {
        const bins = [...new Set(ticketed.map((m) => m.ticket.binCode ?? '-'))].sort();
        return bins.length > 1 ? `${rmaList(members)} satu box, tetapi bin tujuannya berbeda: ${bins.join(', ')}.` : null;
    }
    const mix = koliMixReason(ticketed.map((m) => ({ rmaNumber: m.rmaNumber, instruction: m.ticket, qcDecision: null, partyName: null })));
    return mix && `${rmaList(members)} satu box. ${mix} ${SPLIT_HINT}`;
}

/** Alasan SC belum bisa mengerjakan tiket untuk box ini, atau null. */
export function boxWorkProblem(members: BoxMember[]): string | null {
    const problem = boxTicketProblem(members);
    if (problem) return problem;
    const open = members.filter((m) => m.ticket?.status === 'OPEN');
    return open.length > 0 && uniqueRmas(members).length > 1
        ? `Tiket ${rmaList(open)} di box yang sama belum diterima. Terima dulu tiketnya.`
        : null;
}

/** Pilihan box di form Serahkan ke SC, per orderId. RMA dengan kunci yang sama berada dalam satu box. */
export type BoxChoices = Record<string, string>;

interface HandoverEntry {
    orderId: string;
    rmaNumber: string;
    /** Box saat datang dari kurir, atau saat diambil SC untuk QC ulang. */
    arrivalBoxId: string | null;
}

const choiceKey = (entry: HandoverEntry, choices: BoxChoices) => choices[entry.orderId] ?? entry.arrivalBoxId ?? entry.orderId;

export const joinBox = (choices: BoxChoices, entry: HandoverEntry, target: HandoverEntry): BoxChoices => ({
    ...choices,
    [entry.orderId]: choiceKey(target, choices),
});
/** Kuncinya bukan orderId, supaya RMA lain yang sudah ikut box ini tidak ikut terbawa. */
export const leaveBox = (choices: BoxChoices, orderId: string): BoxChoices => ({ ...choices, [orderId]: `solo:${orderId}` });

/** Box dari RMA yang dicentang. RMA yang tidak dicentang tidak ikut diserahkan, jadi tidak dihitung. */
export const chosenBoxes = (chosen: HandoverEntry[], choices: BoxChoices) =>
    boxesOf(chosen.map((e) => ({ rmaNumber: e.rmaNumber, boxId: choiceKey(e, choices) })));
export const chosenBoxOf = (entry: HandoverEntry, choices: BoxChoices, boxes: Map<string, ScBox>) =>
    boxes.get(choiceKey(entry, choices)) ?? null;

/** Isi tiap box dalam orderId, untuk dikirim ke server. */
export function boxGroups(chosen: HandoverEntry[], choices: BoxChoices): string[][] {
    const keys = chosenBoxes(chosen, choices).keys();
    return [...keys].map((key) => chosen.filter((e) => choiceKey(e, choices) === key).map((e) => e.orderId));
}

/** SC membetulkan tanda satu box supaya sama dengan fisiknya. */
export const changeBoxSchema = z.discriminatedUnion('action', [
    z.object({
        action: z.literal('JOIN'),
        returnItemId: z.string().min(1, 'Barang wajib dipilih.'),
        withItemId: z.string().min(1, 'RMA satu box wajib dipilih.'),
    }),
    z.object({ action: z.literal('LEAVE'), returnItemId: z.string().min(1, 'Barang wajib dipilih.') }),
]);

export interface PlacedItem {
    packingStatus: string;
    released: boolean;
    graded: boolean;
    investigated: boolean;
    /** Sedang di QC untuk QC ulang. */
    atReQc: boolean;
    binCode: string | null;
}

/** Tempat barang yang dipegang SC, atau null bila barangnya tidak sedang di SC. */
export function scPlace(item: PlacedItem): string | null {
    if (item.packingStatus !== 'NOT_APPLICABLE' || item.released || !item.graded || item.investigated || item.atReQc) return null;
    return item.binCode ?? 'belum di rak';
}
