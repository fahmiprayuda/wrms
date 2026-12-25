/** Ringkasan dashboard harian (Issue #77). Murni, tanpa akses database. */
import type { PositionStage } from '@/lib/item-position';

export interface FlowItem {
    stage: PositionStage;
    /** Jenis instruksi RL yang masih aktif. */
    instructionType: string | null;
    /** Keputusan disposisi terakhir. */
    dispositionType: string | null;
}

type ShipOutTarget = 'merchant' | 'customer' | 'other';

const TARGET_BY_INSTRUCTION: Record<string, ShipOutTarget> = {
    SEND_TO_MERCHANT: 'merchant',
    SEND_TO_CUSTOMER: 'customer',
    SEND_TO_SERVICE_CENTER: 'other',
    EXCHANGE_SUPPLIER: 'other',
    SEND_TO_WAREHOUSE_IR: 'other',
};
const TARGET_BY_DISPOSITION: Record<string, ShipOutTarget> = {
    RETURN_TO_MERCHANT: 'merchant',
    RETURN_TO_CUSTOMER: 'customer',
};

/** Instruksi RL adalah acuan tujuan keluar; keputusan QC dipakai selama instruksinya belum ada. */
function shipOutTarget(item: FlowItem): ShipOutTarget {
    return (
        TARGET_BY_INSTRUCTION[item.instructionType ?? ''] ?? TARGET_BY_DISPOSITION[item.dispositionType ?? ''] ?? 'other'
    );
}

export function summarizeFlow(items: FlowItem[]) {
    const flow = { inQc: 0, waitingSc: 0, waitingPutaway: 0, shipOut: { merchant: 0, customer: 0, other: 0 } };
    for (const item of items) {
        if (item.stage === 'QC') flow.inQc++;
        else if (item.stage === 'WAITING_SC') flow.waitingSc++;
        else if (item.stage === 'WAITING_PUTAWAY') flow.waitingPutaway++;
        else if (item.stage === 'PACKER' || item.stage === 'OUTBOUND') flow.shipOut[shipOutTarget(item)]++;
    }
    return flow;
}

export interface QcProgress {
    id: string;
    name: string;
    done: number;
}

/** Semua petugas QC aktif, ditambah peran lain yang ikut memeriksa hari ini. Terbanyak di atas. */
export function mergeQcProgress(inspectors: { id: string; name: string }[], results: QcProgress[]): QcProgress[] {
    const byId = new Map(inspectors.map((i) => [i.id, { id: i.id, name: i.name, done: 0 }]));
    for (const result of results) byId.set(result.id, result);
    return [...byId.values()].sort((a, b) => b.done - a.done || a.name.localeCompare(b.name));
}
