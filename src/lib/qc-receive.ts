import { z } from 'zod';

/**
 * Aturan penerimaan QC dari Inbound (Issue #36): wajib berbasis scan fisik.
 *  - SCAN   : kode yang di-scan harus cocok dengan nomor RMA atau nomor resi (AWB) paketnya.
 *  - MANUAL : fallback HANYA untuk barcode rusak/tidak terbaca; alasan wajib dan tercatat
 *             sebagai MANUAL (terlihat di timeline investigasi sebagai "tanpa bukti scan").
 */
export const qcReceiveSchema = z
    .object({
        shipmentIds: z.array(z.string().min(1)).optional(),
        orderIds: z.array(z.string().min(1)).optional(),
        method: z.enum(['SCAN', 'MANUAL']),
        scannedCode: z.string().trim().max(100).optional(),
        manualReason: z.string().trim().max(300).optional(),
    })
    .superRefine((v, ctx) => {
        const total = (v.shipmentIds?.length ?? 0) + (v.orderIds?.length ?? 0);
        if (total === 0) {
            ctx.addIssue({
                code: 'custom',
                path: ['shipmentIds'],
                message: 'Pilih minimal 1 paket/RMA untuk divalidasi masuk ke antrean QC.',
            });
        }
        if (v.method === 'SCAN' && (v.scannedCode?.length ?? 0) < 3) {
            ctx.addIssue({
                code: 'custom',
                path: ['scannedCode'],
                message: 'Penerimaan lewat scan wajib menyertakan kode yang di-scan.',
            });
        }
        if (v.method === 'MANUAL' && (v.manualReason?.length ?? 0) < 5) {
            ctx.addIssue({
                code: 'custom',
                path: ['manualReason'],
                message: 'Alasan wajib diisi (minimal 5 karakter) untuk penerimaan manual, mis. barcode rusak.',
            });
        }
    });

export type QcReceiveInput = z.infer<typeof qcReceiveSchema>;

function normalize(code: string | null | undefined): string {
    return (code ?? '').trim().toUpperCase();
}

/** Kode hasil scan harus sama dengan nomor RMA atau nomor resi (AWB) target. */
export function scannedCodeMatches(
    scannedCode: string,
    target: { rmaNumber: string; trackingNumber?: string | null }
): boolean {
    const code = normalize(scannedCode);
    if (!code) return false;
    return code === normalize(target.rmaNumber) || code === normalize(target.trackingNumber);
}

interface ScanRow {
    qcReceivedAt?: Date | string | null;
    /** Hanya untuk QC ulang: sedang dicari di Investigasi. */
    missing?: boolean;
}

/** Paket di manifest ini masih menunggu di-scan QC. */
export const isAwaitingScan = (row: ScanRow) => !row.qcReceivedAt && !row.missing;

/** Paket satu manifest yang belum di-scan, termasuk data lama tanpa ReturnShipment. */
export const awaitingScanRows = (m: { returnShipments: ScanRow[]; returnOrders: ScanRow[] }) =>
    [...m.returnShipments, ...m.returnOrders].filter(isAwaitingScan);

/** Tinggal ditekan Selesai Terima: semua paketnya sudah di-scan. Surat jalan QC ulang tidak punya langkah ini. */
export const isReadyToComplete = (m: {
    reQc?: boolean;
    completedAt: Date | string | null;
    returnShipments: ScanRow[];
    returnOrders: ScanRow[];
}) => !m.reQc && !m.completedAt && awaitingScanRows(m).length === 0;
