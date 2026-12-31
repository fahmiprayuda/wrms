/** Tujuan dan asal barang di jalur Packer dan Outbound (Issue #119). Murni, aman di client. */
import type { Prisma } from '@prisma/client';
import { isShipOutDisposition, UNKNOWN_SENDER, type ShipOutDispositionType } from '@/constants/rma';
import type { KoliInstruction, KoliItem } from '@/lib/koli';
import { ACTIVE_INSTRUCTION_STATUSES, INSTRUCTION_TYPE_LABELS, isShippingType, type InstructionType } from '@/lib/rl-instruction';

/** Relasi barang yang dibaca fungsi di file ini: disposisi terakhir dan tiket aktif. */
export const shipOutInclude = {
    dispositionActions: { orderBy: { executedAt: 'desc' }, take: 1, select: { actionType: true } },
    instructions: { where: { status: { in: ACTIVE_INSTRUCTION_STATUSES } } },
} satisfies Prisma.ReturnItemInclude;

export interface ShipOutItem {
    dispositionActions: { actionType: string }[];
    instructions: { type: InstructionType; destinationName: string | null }[];
}

/** Keputusan QC ditulis dengan istilah instruksi RL supaya keduanya bisa dibandingkan. */
const DECISION_TYPES: Record<ShipOutDispositionType, InstructionType> = {
    RETURN_TO_MERCHANT: 'SEND_TO_MERCHANT',
    RETURN_TO_CUSTOMER: 'SEND_TO_CUSTOMER',
};

/** Keputusan kirim dari QC, null bila barang datang dari Stock Control. */
function qcDecisionOf(item: Pick<ShipOutItem, 'dispositionActions'>): InstructionType | null {
    const action = item.dispositionActions[0]?.actionType;
    return action && isShipOutDisposition(action) ? DECISION_TYPES[action] : null;
}

/** Barang di jalur ini hanya datang dari QC lewat keputusan kirim, atau dari Stock Control lewat tiket RL. */
export const originText = (item: Pick<ShipOutItem, 'dispositionActions'>) => (qcDecisionOf(item) ? 'Dari QC' : 'Dari SC');

/** Tujuan dari instruksi kirim RL, atau dari keputusan QC bila instruksinya belum ada. Null bila keduanya tidak ada. */
export function shipOutTarget(item: ShipOutItem): { type: InstructionType; name: string | null } | null {
    const instruction = item.instructions.find((i) => isShippingType(i.type));
    if (instruction) return { type: instruction.type, name: instruction.destinationName };
    const decision = qcDecisionOf(item);
    return decision && { type: decision, name: null };
}

export function destinationText(item: ShipOutItem): string {
    const target = shipOutTarget(item);
    return target ? [INSTRUCTION_TYPE_LABELS[target.type], target.name].filter(Boolean).join(' · ') : 'Belum ada instruksi';
}

/** Barang dalam bentuk yang dipakai aturan isi box. */
export function toKoliItem(item: {
    merchantName: string | null;
    returnOrder: { rmaNumber: string; senderName: string };
    dispositionActions: { actionType: string }[];
    instructions: KoliInstruction[];
}): KoliItem {
    const { rmaNumber, senderName } = item.returnOrder;
    const qcDecision = qcDecisionOf(item);
    const customer = senderName === UNKNOWN_SENDER ? null : senderName;
    return {
        rmaNumber,
        instruction: item.instructions[0] ?? null,
        qcDecision,
        partyName: qcDecision === 'SEND_TO_CUSTOMER' ? customer : item.merchantName,
    };
}
