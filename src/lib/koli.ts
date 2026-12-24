/**
 * Aturan koli dan serah terima kurir (Issue #47). Murni tanpa dependensi server,
 * sehingga aman dipakai di client component dan mudah dites.
 */
import { isShippingType, type InstructionType } from '@/lib/rl-instruction';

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
}

const normalize = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
export const sameText = (a: string | null | undefined, b: string | null | undefined) => normalize(a) === normalize(b);

/** Jenis yang barangnya boleh keluar tanpa AWB. */
export const AWB_OPTIONAL_TYPES: readonly InstructionType[] = ['EXCHANGE_SUPPLIER', 'SEND_TO_WAREHOUSE_IR'];

/**
 * Alasan barang-barang ini tidak boleh berada dalam satu koli, atau null bila boleh.
 * Beberapa RMA hanya boleh digabung bila semuanya punya instruksi pengiriman yang sama.
 */
export function koliMixReason(items: KoliItem[]): string | null {
    const shipping = items.flatMap((i) => (i.instruction && isShippingType(i.instruction.type) ? [i.instruction] : []));
    if (shipping.length < items.length && new Set(items.map((i) => i.rmaNumber)).size > 1) {
        return 'Barang tanpa instruksi pengiriman RL tidak boleh digabung dengan RMA lain.';
    }
    if (new Set(shipping.map((i) => `${i.type}|${normalize(i.destinationName)}`)).size > 1) {
        return 'Jenis instruksi atau tujuan dalam satu koli tidak sama.';
    }
    // Logistik kosong berarti "menyusul", jadi tidak dianggap berbeda.
    if (new Set(shipping.map((i) => normalize(i.logisticsPartner)).filter(Boolean)).size > 1) {
        return 'Logistik dalam satu koli tidak sama.';
    }
    return null;
}

/** AWB per RMA: dari instruksi RL, atau dari isian Outbound bila RL belum mengisi. */
export function resolveAwbs(items: KoliItem[], input: Record<string, string>): Map<string, string | null> {
    const result = new Map<string, string | null>();
    for (const rma of new Set(items.map((i) => i.rmaNumber))) {
        const instructions = items.flatMap((i) => (i.rmaNumber === rma && i.instruction ? [i.instruction] : []));
        const fromRl = [...new Set(instructions.map((i) => i.outboundAwb?.trim()).filter((a): a is string => Boolean(a)))];
        const typed = input[rma]?.trim() || '';
        if (fromRl.length > 1) throw new Error(`${rma}: instruksi RL berisi lebih dari satu AWB.`);
        if (fromRl[0] && typed && !sameText(typed, fromRl[0])) {
            throw new Error(`${rma}: AWB tidak sama dengan instruksi RL (${fromRl[0]}).`);
        }
        const awb = fromRl[0] || typed || null;
        if (!awb && instructions.some((i) => !AWB_OPTIONAL_TYPES.includes(i.type))) {
            throw new Error(`${rma}: AWB wajib diisi.`);
        }
        result.set(rma, awb);
    }
    const used = [...result.values()].filter(Boolean).map(normalize);
    if (new Set(used).size !== used.length) throw new Error('Satu AWB hanya boleh untuk satu RMA.');
    return result;
}
