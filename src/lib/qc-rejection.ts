/** Aturan serah terima Inbound → QC dan paket yang ditolak QC (Issue #83). Murni, aman di client. */
import { z } from 'zod';

export const QC_RESOLUTION_LABELS = {
    MISINPUT: 'Salah input',
    NOT_ARRIVED: 'Barang belum sampai',
    FOUND: 'Barang ketemu',
    LOST: 'Barang hilang',
} as const;
export type QcRejectionResolution = keyof typeof QC_RESOLUTION_LABELS;

/** Keterangan yang bisa dipilih Lead. "Ketemu" tertutup sendiri saat QC men-scan paketnya. */
export const LEAD_RESOLUTIONS = ['MISINPUT', 'NOT_ARRIVED', 'LOST'] as const;

/** RMA-nya ternyata tidak pernah datang, jadi kedatangannya tidak dihitung. */
export const isVoided = (resolution: string | null) => resolution === 'MISINPUT' || resolution === 'NOT_ARRIVED';

const LEAD_ROLES: readonly string[] = ['WAREHOUSE_LEAD', 'SUPER_ADMIN'];
export const canResolveRejection = (role: string | null | undefined) => Boolean(role && LEAD_ROLES.includes(role));
export const canReceiveForQc = (role: string | null | undefined) => role === 'QC_INSPECTOR' || canResolveRejection(role);

/** Menutup serah terima setara tanda tangan, jadi hanya penerima yang dipilih atau Lead sebagai pengganti. */
export function canCompleteHandover(
    manifest: { receivedByQcId: string | null },
    user: { id: string; role: string | null | undefined }
): boolean {
    if (canResolveRejection(user.role)) return true;
    if (user.role !== 'QC_INSPECTOR') return false;
    // Manifest lama tidak punya penerima.
    return !manifest.receivedByQcId || manifest.receivedByQcId === user.id;
}

/** Kasusnya bisa diputuskan Lead sekarang. Paket yang diserahkan lagi menunggu hasil scan QC dulu. */
export const isAwaitingDecision = (c: { status: string; shipment: { qcHandoverAt: Date | string | null } | null }) =>
    c.status === 'OPEN' && !c.shipment?.qcHandoverAt;

export const MIN_REJECT_REASON = 5;
export const completeHandoverSchema = z.object({
    manifestId: z.string().min(1, 'Manifest wajib dipilih.'),
    reason: z.string().trim().max(300, 'Alasan maksimal 300 karakter.').optional().default(''),
});

const optionalText = (max: number, name: string) =>
    z.string().trim().max(max, `${name} maksimal ${max} karakter.`).optional().default('');

export const rejectionActionSchema = z.discriminatedUnion('action', [
    z
        .object({
            action: z.literal('RESOLVE'),
            resolution: z.enum(LEAD_RESOLUTIONS, 'Keterangan wajib dipilih.'),
            notes: optionalText(500, 'Catatan'),
            correctRmaNumber: optionalText(100, 'RMA yang benar'),
            bacNumber: optionalText(60, 'Nomor BAC'),
        })
        .superRefine((v, ctx) => {
            if (v.resolution === 'LOST' && v.bacNumber.length < 3) {
                ctx.addIssue({ code: 'custom', path: ['bacNumber'], message: 'Nomor BAC wajib diisi (minimal 3 karakter) untuk barang hilang.' });
            }
        }),
    z.object({ action: z.literal('APPROVE_RE_ARRIVAL') }),
]);

export interface RejectionState {
    status: 'OPEN' | 'SOLVED';
    resolution: QcRejectionResolution | null;
    resolvedAt: Date | null;
    shipmentType: string;
    arrivedShipmentId: string | null;
    reArrivalApprovedAt: Date | null;
    /** Kedatangan yang ditolak; null bila sudah dibatalkan. */
    shipment: { qcHandoverAt: Date | null } | null;
}

/**
 * Arti scan RMA di Inbound bila RMA itu punya kasus "Ditolak QC":
 * - INVESTIGATING: kasusnya masih terbuka dan paketnya sekarang datang.
 * - FIRST_ARRIVAL: kasus sudah ditutup karena barangnya tidak pernah datang, dan sekarang datang.
 * - LOST: pernah dinyatakan hilang dan belum diizinkan Lead.
 * - null: tidak perlu peringatan.
 */
export type RejectionAlertKind = 'INVESTIGATING' | 'FIRST_ARRIVAL' | 'LOST';

export function rejectionAlertKind(r: RejectionState, lastArrivalAt: Date | null): RejectionAlertKind | null {
    if (r.status === 'OPEN') {
        // Sudah diserahkan lagi ke QC berarti barangnya ketemu.
        return r.arrivedShipmentId || r.shipment?.qcHandoverAt ? null : 'INVESTIGATING';
    }
    if (r.resolution === 'FOUND') return null;
    if (r.resolution === 'LOST' && !r.reArrivalApprovedAt) return 'LOST';
    // RMA ini sudah datang lagi setelah kasusnya ditutup.
    if (lastArrivalAt && r.resolvedAt && lastArrivalAt > r.resolvedAt) return null;
    return 'FIRST_ARRIVAL';
}

export interface RejectionAlert {
    kind: RejectionAlertKind;
    /** True bila penerimaannya harus menunggu izin Lead. */
    blocked: boolean;
    resolution: QcRejectionResolution | null;
    inputByName: string;
    arrivedAt: Date | string;
    resolvedByName: string | null;
    correctRmaNumber: string | null;
}
