/** Ringkasan dashboard harian (Issue #77). Murni, tanpa akses database. */
import type { PositionStage } from '@/lib/item-position';
import { getPresence } from '@/lib/presence';

export interface FlowItem {
    stage: PositionStage;
    /** Waktu QC menerima kedatangan yang membawa barang ini. */
    qcReceivedAt: Date | null;
    /** Tiket QC ulang yang masih aktif. */
    reQc: { sentToQcAt: Date | null; qcDoneAt: Date | null } | null;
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

/** `startOfToday` memisahkan pekerjaan yang masuk hari ini dari sisa hari sebelumnya. */
export function summarizeFlow(items: FlowItem[], startOfToday: Date) {
    const flow = {
        inQc: 0,
        qc: { waitingReceipt: 0, pending: 0, carriedOver: 0, waitingReturn: 0 },
        waitingSc: 0,
        waitingPutaway: 0,
        shipOut: { merchant: 0, customer: 0, other: 0 },
    };
    for (const item of items) {
        if (item.stage === 'QC') {
            flow.inQc++;
            const receivedAt = item.reQc?.sentToQcAt ?? item.qcReceivedAt;
            if (item.reQc?.sentToQcAt && item.reQc.qcDoneAt) flow.qc.waitingReturn++;
            else if (!receivedAt) flow.qc.waitingReceipt++;
            else {
                flow.qc.pending++;
                if (receivedAt < startOfToday) flow.qc.carriedOver++;
            }
        } else if (item.stage === 'WAITING_SC') flow.waitingSc++;
        else if (item.stage === 'WAITING_PUTAWAY') flow.waitingPutaway++;
        else if (item.stage === 'PACKER' || item.stage === 'OUTBOUND') flow.shipOut[shipOutTarget(item)]++;
    }
    return flow;
}

export interface QcOfficer {
    id: string;
    name: string;
    lastSeenAt: Date | null;
}
export interface QcProgress extends QcOfficer {
    done: number;
    online: boolean;
    presence: string;
}

/** Semua petugas QC aktif, ditambah peran lain yang ikut memeriksa hari ini. Yang online di atas. */
export function mergeQcProgress(
    inspectors: QcOfficer[],
    results: (QcOfficer & { done: number })[],
    now: Date = new Date()
): QcProgress[] {
    const byId = new Map(inspectors.map((i) => [i.id, { ...i, done: 0 }]));
    for (const result of results) byId.set(result.id, result);
    return [...byId.values()]
        .map((p) => {
            const { online, label } = getPresence(p.lastSeenAt, now);
            return { ...p, online, presence: label };
        })
        .sort((a, b) => Number(b.online) - Number(a.online) || b.done - a.done || a.name.localeCompare(b.name));
}

/** Dua huruf untuk avatar petugas. */
export function initialsOf(name: string): string {
    const words = name.trim().split(/\s+/);
    return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

export const STORAGE_FILTERS = ['ALL', 'FILLED', 'EMPTY'] as const;
export type StorageFilter = (typeof STORAGE_FILTERS)[number];

export function filterStorage<T extends { occupied: number }>(storage: T[], filter: StorageFilter): T[] {
    if (filter === 'ALL') return storage;
    return storage.filter((s) => s.occupied > 0 === (filter === 'FILLED'));
}
