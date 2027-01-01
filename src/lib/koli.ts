/**
 * Aturan koli dan serah terima kurir (Issue #47, #119). Murni tanpa dependensi server,
 * sehingga aman dipakai di client component dan mudah dites.
 */
import { INSTRUCTION_TYPE_LABELS, isShippingType, type InstructionType } from '@/lib/rl-instruction';
import { isSameCode } from '@/lib/shared-awb';

export interface KoliInstruction {
    type: InstructionType;
    destinationName: string | null;
    logisticsPartner: string | null;
    outboundAwb: string | null;
}

export interface KoliItem {
    rmaNumber: string;
    /** Tiket aktif barang, null bila tidak ada. */
    instruction: KoliInstruction | null;
    /** Keputusan kirim dari QC, null bila barang datang dari Stock Control. */
    qcDecision: InstructionType | null;
    /** Nama merchant atau customer sesuai keputusan QC, null bila datanya tidak ada. */
    partyName: string | null;
}

const normalize = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
export const sameText = (a: string | null | undefined, b: string | null | undefined) => normalize(a) === normalize(b);

/** Nilai yang berbeda menurut `sameText`, sudah urut supaya pesannya tetap. Yang kosong tidak ikut. */
const distinctTexts = (values: (string | null)[]): string[] =>
    [...new Map(values.filter((v) => normalize(v)).map((v) => [normalize(v), v!.trim()])).values()].sort();

/** Jenis yang barangnya boleh keluar tanpa AWB. */
export const AWB_OPTIONAL_TYPES: readonly InstructionType[] = ['EXCHANGE_SUPPLIER', 'SEND_TO_WAREHOUSE_IR'];

/**
 * Alasan barang-barang ini tidak boleh berada dalam satu koli, atau null bila boleh.
 * Barang yang belum punya instruksi RL dibandingkan lewat keputusan QC. Aturan lengkapnya berlaku lagi
 * saat serah ke kurir, ketika semuanya sudah punya instruksi.
 */
export function koliMixReason(items: KoliItem[]): string | null {
    const shipping = items.flatMap((i) => (i.instruction && isShippingType(i.instruction.type) ? [i.instruction] : []));
    const waiting = items.filter((i) => !i.instruction || !isShippingType(i.instruction.type));

    const unknown = waiting.find((i) => !i.qcDecision);
    if (unknown && new Set(items.map((i) => i.rmaNumber)).size > 1) {
        return `${unknown.rmaNumber} belum punya tujuan, jadi tidak boleh digabung dengan RMA lain.`;
    }

    const types = new Set([...shipping.map((i) => i.type), ...waiting.flatMap((i) => i.qcDecision ?? [])]);
    if (types.size > 1) {
        return `Jenis tujuan dalam satu box tidak sama: ${[...types].map((t) => INSTRUCTION_TYPE_LABELS[t]).sort().join(', ')}.`;
    }
    if (new Set(shipping.map((i) => normalize(i.destinationName))).size > 1) {
        return `Nama tujuan dalam satu box tidak sama: ${distinctTexts(shipping.map((i) => i.destinationName)).join(', ')}.`;
    }
    const parties = distinctTexts(waiting.map((i) => i.partyName));
    if (parties.length > 1) return `Nama tujuan dalam satu box tidak sama: ${parties.join(', ')}.`;

    // Logistik kosong berarti "menyusul", jadi tidak dianggap berbeda.
    const logistics = distinctTexts(shipping.map((i) => i.logisticsPartner));
    if (logistics.length > 1) return `Logistik dalam satu box tidak sama: ${logistics.join(', ')}.`;
    return null;
}

/** Yang diperlukan `resolveAwbs` dari sebuah barang. */
type AwbItem = Pick<KoliItem, 'rmaNumber' | 'instruction'> & { koliCode: string };

/** Kunci isian AWB. Dua barang satu RMA di box berbeda dikirim dengan resi masing-masing (Issue #139). */
export const awbKey = ({ koliCode, rmaNumber }: { koliCode: string; rmaNumber: string }) => `${koliCode}|${rmaNumber}`;

/** AWB per RMA di tiap box: dari instruksi RL, atau dari isian Outbound bila RL belum mengisi. Kuncinya `awbKey`. */
export function resolveAwbs(items: AwbItem[], input: Record<string, string>): Map<string, string | null> {
    const result = new Map<string, string | null>();
    const rmasOfAwb = new Map<string, Set<string>>();
    for (const [key, { rmaNumber: rma }] of new Map(items.map((i) => [awbKey(i), i]))) {
        const instructions = items.flatMap((i) => (awbKey(i) === key && i.instruction ? [i.instruction] : []));
        const fromRl = [...new Set(instructions.map((i) => i.outboundAwb?.trim()).filter((a): a is string => Boolean(a)))];
        const typed = input[key]?.trim() || '';
        if (fromRl.length > 1) throw new Error(`${rma}: instruksi RL berisi lebih dari satu AWB.`);
        if (fromRl[0] && typed && !sameText(typed, fromRl[0])) {
            throw new Error(`${rma}: AWB tidak sama dengan instruksi RL (${fromRl[0]}).`);
        }
        const awb = fromRl[0] || typed || null;
        if (!awb && instructions.some((i) => !AWB_OPTIONAL_TYPES.includes(i.type))) {
            throw new Error(`${rma}: AWB wajib diisi.`);
        }
        result.set(key, awb);
        if (awb) rmasOfAwb.set(normalize(awb), new Set([...(rmasOfAwb.get(normalize(awb)) ?? []), rma]));
    }
    if ([...rmasOfAwb.values()].some((rmas) => rmas.size > 1)) throw new Error('Satu AWB hanya boleh untuk satu RMA.');
    return result;
}

interface RmaItem {
    returnOrder: { rmaNumber: string };
}

const sortedRmas = (rmaNumbers: string[]) => [...new Set(rmaNumbers)].sort();
/** No RMA dari barang-barang ini, tanpa pengulangan dan sudah urut. */
export const rmasOf = (items: RmaItem[]) => sortedRmas(items.map((i) => i.returnOrder.rmaNumber));

/** Urutan tiap RMA dalam box, misalnya "2/3". Mengikuti No RMA supaya sama di semua halaman dan cetakan. */
export function boxOrders(rmaNumbers: string[]): Map<string, string> {
    const rmas = sortedRmas(rmaNumbers);
    return new Map(rmas.map((rma, i) => [rma, `${i + 1}/${rmas.length}`]));
}

const NAMED_RMAS = 3;
/** Sebutan box di pesan. Box tidak punya nomor sendiri, jadi disebut dari No RMA isinya. */
export function boxName(rmaNumbers: string[]): string {
    const rmas = sortedRmas(rmaNumbers);
    const rest = rmas.length - NAMED_RMAS;
    return `Box ${rmas.slice(0, NAMED_RMAS).join(', ')}${rest > 0 ? ` dan ${rest} RMA lain` : ''}`;
}

/** Berat dan seluruh isi box, untuk query barang yang dikelompokkan dengan `groupBoxes`. */
export const boxContentsSelect = {
    select: { weightKg: true, items: { select: { returnOrder: { select: { rmaNumber: true } } } } },
} as const;

export interface BoxedItem extends RmaItem {
    packageCode: string | null;
    koli: { weightKg: number | null; items: RmaItem[] } | null;
}

/** Isi box urut No RMA, beserta urutannya. `contents` adalah seluruh isi box bila `items` hanya sebagian. */
export function orderBox<T extends RmaItem>(items: T[], contents: RmaItem[] = items): (T & { boxOrder: string })[] {
    const orders = boxOrders(rmasOf(contents));
    const rank = [...orders.keys()];
    return items
        .map((item) => ({ ...item, boxOrder: orders.get(item.returnOrder.rmaNumber) ?? '-' }))
        .sort((a, b) => rank.indexOf(a.returnOrder.rmaNumber) - rank.indexOf(b.returnOrder.rmaNumber));
}

export interface Box<T> {
    /** Kunci internal, tidak untuk ditampilkan. */
    code: string;
    weightKg: number | null;
    rmaNumbers: string[];
    items: (T & { boxOrder: string })[];
}

/** Kelompokkan barang per box. Urutan box mengikuti kemunculan pertamanya di daftar. */
export function groupBoxes<T extends BoxedItem>(items: T[]): Box<T>[] {
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const code = item.packageCode ?? '';
        groups.set(code, [...(groups.get(code) ?? []), item]);
    }
    return [...groups].map(([code, group]) => {
        const contents = group[0].koli?.items ?? group;
        return {
            code,
            weightKg: group[0].koli?.weightKg ?? null,
            rmaNumbers: rmasOf(contents),
            items: orderBox(group, contents),
        };
    });
}

/** Box yang memuat No RMA atau AWB keluar hasil scan. Lebih dari satu bila barang satu RMA dikemas terpisah. */
export function findBoxes<T extends { items: { rmaNumber: string; outboundAwb: string | null }[] }>(boxes: T[], code: string): T[] {
    return boxes.filter((box) =>
        box.items.some((i) => isSameCode(i.rmaNumber, code) || (i.outboundAwb !== null && isSameCode(i.outboundAwb, code)))
    );
}
