import { z } from 'zod';

/**
 * Aturan murni (tanpa dependensi DB) untuk room "Investigasi" (Issue #36):
 * barang yang dikembalikan Packer karena "actual fisik tidak diterima".
 */

export type InvestigationStatusValue = 'OPEN' | 'PENDING_BAC' | 'RESOLVED' | 'CLOSED_LOST';
export type InvestigationRootCauseValue = 'MISSED_HANDOVER' | 'QC_INPUT_ERROR' | 'NOT_FOUND';

/** Status yang menahan barang: tidak boleh diserahkan ke Packer selama salah satu ini aktif. */
export const ACTIVE_INVESTIGATION_STATUSES = ['OPEN', 'PENDING_BAC'] as const;

export function isActiveInvestigation(status: string): boolean {
    return (ACTIVE_INVESTIGATION_STATUSES as readonly string[]).includes(status);
}

// ---------------------------------------------------------------------------
// Aksi & transisi status
// ---------------------------------------------------------------------------

/**
 * Aksi QC pada sebuah investigasi:
 *  - FOUND_AT_QC  : kasus 1, fisik ketemu di meja QC (ketinggalan, tidak ikut diserahkan).
 *  - REQUEST_REQC : kasus 2, fisik ada tapi QC salah input Action -> buka untuk revisi (re-QC).
 *  - NOT_FOUND    : kasus 3, fisik tidak ditemukan -> data digantung sampai ada nomor BAC.
 *  - RECORD_BAC   : mencatat nomor BAC pada investigasi PENDING_BAC -> CLOSED_LOST.
 *  - COMPLETE_REQC: sistem, dipanggil otomatis saat re-QC selesai (kasus 2) -> RESOLVED.
 */
export type InvestigationAction =
    | 'FOUND_AT_QC'
    | 'REQUEST_REQC'
    | 'NOT_FOUND'
    | 'RECORD_BAC'
    | 'COMPLETE_REQC';

export interface InvestigationState {
    status: InvestigationStatusValue;
    rootCause: InvestigationRootCauseValue | null;
}

export function resolveInvestigationTransition(
    current: InvestigationState,
    action: InvestigationAction
): InvestigationState {
    const { status, rootCause } = current;

    if (status === 'RESOLVED' || status === 'CLOSED_LOST') {
        throw new Error(
            `Investigasi sudah ditutup (${status}) dan tidak bisa diubah lagi.`
        );
    }

    switch (action) {
        case 'FOUND_AT_QC':
            return { status: 'RESOLVED', rootCause: 'MISSED_HANDOVER' };

        case 'REQUEST_REQC':
            return { status: 'OPEN', rootCause: 'QC_INPUT_ERROR' };

        case 'NOT_FOUND':
            if (status !== 'OPEN') {
                throw new Error('Hanya investigasi berstatus OPEN yang bisa ditandai "fisik tidak ditemukan".');
            }
            return { status: 'PENDING_BAC', rootCause: 'NOT_FOUND' };

        case 'RECORD_BAC':
            if (status !== 'PENDING_BAC') {
                throw new Error('Nomor BAC hanya bisa dicatat untuk investigasi berstatus PENDING_BAC.');
            }
            return { status: 'CLOSED_LOST', rootCause: 'NOT_FOUND' };

        case 'COMPLETE_REQC':
            if (status !== 'OPEN' || rootCause !== 'QC_INPUT_ERROR') {
                throw new Error('Revisi QC hanya bisa menutup investigasi yang sudah dibuka untuk revisi.');
            }
            return { status: 'RESOLVED', rootCause: 'QC_INPUT_ERROR' };

        default: {
            const exhaustive: never = action;
            throw new Error(`Aksi investigasi tidak dikenal: ${String(exhaustive)}`);
        }
    }
}

/** Barang boleh di-QC ulang hanya bila investigasi dibuka untuk revisi (kasus 2). */
export function allowsReQc(inv: InvestigationState): boolean {
    return inv.status === 'OPEN' && inv.rootCause === 'QC_INPUT_ERROR';
}

// ---------------------------------------------------------------------------
// Hak akses
// ---------------------------------------------------------------------------

export const INVESTIGATION_RESOLVER_ROLES = ['QC_INSPECTOR', 'WAREHOUSE_LEAD', 'SUPER_ADMIN'] as const;
export const BAC_RECORDER_ROLES = ['WAREHOUSE_LEAD', 'SUPER_ADMIN'] as const;

export function canPerformInvestigationAction(
    role: string | null | undefined,
    action: Exclude<InvestigationAction, 'COMPLETE_REQC'>
): boolean {
    if (!role) return false;
    const allowed: readonly string[] =
        action === 'RECORD_BAC' ? BAC_RECORDER_ROLES : INVESTIGATION_RESOLVER_ROLES;
    return allowed.includes(role);
}

// ---------------------------------------------------------------------------
// Validasi input
// ---------------------------------------------------------------------------

export const investigationActionSchema = z
    .object({
        investigationId: z.string().min(1, 'investigationId wajib diisi.'),
        action: z.enum(['FOUND_AT_QC', 'REQUEST_REQC', 'NOT_FOUND', 'RECORD_BAC']),
        notes: z.string().trim().max(500, 'Catatan maksimal 500 karakter.').optional(),
        bacNumber: z.string().trim().max(60, 'Nomor BAC maksimal 60 karakter.').optional(),
    })
    .superRefine((v, ctx) => {
        if (v.action === 'NOT_FOUND' && (v.notes?.length ?? 0) < 5) {
            ctx.addIssue({
                code: 'custom',
                path: ['notes'],
                message: 'Catatan pencarian wajib diisi (minimal 5 karakter) saat menandai fisik tidak ditemukan.',
            });
        }
        if (v.action === 'RECORD_BAC' && (v.bacNumber?.length ?? 0) < 3) {
            ctx.addIssue({
                code: 'custom',
                path: ['bacNumber'],
                message: 'Nomor BAC wajib diisi (minimal 3 karakter).',
            });
        }
    });

export type InvestigationActionInput = z.infer<typeof investigationActionSchema>;

// ---------------------------------------------------------------------------
// Jejak serah terima & penanggung jawab
// ---------------------------------------------------------------------------

export type CustodyStage =
    | 'PACKER_RECEIPT'
    | 'QC_RECEIPT'
    | 'INBOUND_HANDOVER'
    | 'INBOUND_REGISTERED';

export interface CustodyEvent {
    action: string;
    performedAt: Date | string;
    performedById: string;
    performedByName?: string | null;
    /** Hanya untuk QC_MANIFEST_RECEIVED: metode penerimaan yang dicatat saat itu. */
    receiveMethod?: 'SCAN' | 'MANUAL' | null;
}

export interface ResponsibleParty {
    userId: string | null;
    userName: string | null;
    stage: CustodyStage | null;
    receivedAt: Date | string | null;
    /** True bila penerimaan terakhir TIDAK didukung bukti scan (MANUAL atau tanpa catatan metode). */
    lacksScanEvidence: boolean;
    /** True bila rantai tidak lengkap sampai ke penerimaan fisik QC. */
    incompleteChain: boolean;
}

/** Event yang berarti "seseorang mengonfirmasi menerima fisik barang". */
const PHYSICAL_RECEIPT_ACTIONS: Record<string, CustodyStage> = {
    QC_MANIFEST_RECEIVED: 'QC_RECEIPT',
    PACKER_RECEIPT_CONFIRMED: 'PACKER_RECEIPT',
};

function toTime(value: Date | string): number {
    return new Date(value).getTime();
}

/**
 * Penanggung jawab = penerima terakhir yang mengonfirmasi menerima fisik barang.
 * Fallback bila belum ada konfirmasi fisik: serah terima Inbound, lalu pendaftaran Inbound
 * (rantai ditandai tidak lengkap).
 */
export function deriveResponsibleParty(events: CustodyEvent[]): ResponsibleParty {
    const sorted = [...events].sort((a, b) => toTime(a.performedAt) - toTime(b.performedAt));

    const lastReceipt = [...sorted].reverse().find((e) => e.action in PHYSICAL_RECEIPT_ACTIONS);
    if (lastReceipt) {
        const stage = PHYSICAL_RECEIPT_ACTIONS[lastReceipt.action];
        return {
            userId: lastReceipt.performedById,
            userName: lastReceipt.performedByName ?? null,
            stage,
            receivedAt: lastReceipt.performedAt,
            lacksScanEvidence:
                lastReceipt.action === 'QC_MANIFEST_RECEIVED' && lastReceipt.receiveMethod !== 'SCAN',
            incompleteChain: false,
        };
    }

    const fallbacks: Array<[string, CustodyStage]> = [
        ['HANDOVER_TO_QC', 'INBOUND_HANDOVER'],
        ['INBOUND_REGISTERED', 'INBOUND_REGISTERED'],
    ];
    for (const [action, stage] of fallbacks) {
        const ev = [...sorted].reverse().find((e) => e.action === action);
        if (ev) {
            return {
                userId: ev.performedById,
                userName: ev.performedByName ?? null,
                stage,
                receivedAt: ev.performedAt,
                lacksScanEvidence: true,
                incompleteChain: true,
            };
        }
    }

    return {
        userId: null,
        userName: null,
        stage: null,
        receivedAt: null,
        lacksScanEvidence: true,
        incompleteChain: true,
    };
}

/** Label tampilan untuk event di timeline investigasi. */
export const CUSTODY_EVENT_LABELS: Record<string, string> = {
    INBOUND_REGISTERED: 'Barang diterima & didaftarkan di Inbound',
    HANDOVER_TO_QC: 'Diserahkan Inbound ke QC',
    QC_MANIFEST_RECEIVED: 'Diterima fisik oleh QC',
    HANDOVER_TO_PACKER: 'Diserahkan QC ke Packer (manifest dibuat)',
    PACKER_RECEIPT_CONFIRMED: 'Diterima fisik oleh Packer',
    PACKER_RETURNED_TO_QC: 'Packer: fisik tidak diterima, dikembalikan ke QC',
    INVESTIGATION_OPENED: 'Investigasi dibuka',
    INVESTIGATION_RESOLVED: 'Investigasi diselesaikan',
    INVESTIGATION_REQC_REQUESTED: 'Dibuka untuk revisi data QC (re-QC)',
    INVESTIGATION_NOT_FOUND: 'Ditandai: fisik tidak ditemukan',
    INVESTIGATION_BAC_RECORDED: 'Nomor BAC dicatat, investigasi ditutup (hilang)',
};

export const CUSTODY_AUDIT_ACTIONS = Object.keys(CUSTODY_EVENT_LABELS);

export const STAGE_LABELS: Record<CustodyStage, string> = {
    PACKER_RECEIPT: 'Penerimaan Packer',
    QC_RECEIPT: 'Penerimaan QC dari Inbound',
    INBOUND_HANDOVER: 'Serah terima Inbound → QC',
    INBOUND_REGISTERED: 'Pendaftaran di Inbound',
};
