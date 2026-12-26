/** Pelengkapan data barang untuk RMA di luar Master Data (Issue #81). Murni, aman di client. */
import { z } from 'zod';
import { missingPackageLock } from '@/lib/investigation';
import { OWNERSHIP_BY_TRADE_TYPE } from '@/lib/master-data-import';

export const INCOMPLETE_ITEM_LABEL = 'Data belum lengkap';

const requiredText = (name: string) =>
    z.string().trim().min(1, `${name} wajib diisi.`).max(200, `${name} maksimal 200 karakter.`);

export const completeItemDataSchema = z
    .object({
        returnOrderId: z.string().min(1, 'RMA wajib dipilih.'),
        tradeType: z.enum(['TD', 'TC', 'CC'], 'Tipe trade wajib dipilih.'),
        items: z
            .array(
                z.object({
                    sku: requiredText('SKU'),
                    productName: requiredText('Nama produk'),
                    quantity: z
                        .number('Quantity harus berupa angka.')
                        .int('Quantity harus bilangan bulat.')
                        .min(1, 'Quantity minimal 1.')
                        .max(9999, 'Quantity maksimal 9999.'),
                    merchantName: z.string().trim().max(200, 'Nama merchant maksimal 200 karakter.').nullish(),
                })
            )
            .length(1, 'Satu RMA hanya boleh berisi satu SKU.'),
    })
    .refine((d) => d.tradeType === 'TD' || d.items.every((i) => i.merchantName), {
        message: 'Nama merchant wajib diisi untuk TC dan CC.',
        path: ['items'],
    })
    // Kepemilikan selalu mengikuti tipe trade, sama seperti import Master Data.
    .transform((d) => ({
        ...d,
        items: d.items.map((i) => ({
            ...i,
            tradeType: d.tradeType,
            ownershipType: OWNERSHIP_BY_TRADE_TYPE[d.tradeType],
            merchantName: d.tradeType === 'TD' ? null : i.merchantName!,
        })),
    }));

export interface CompletionState {
    rmaNumber: string;
    status: string;
    qcReceivedAt: Date | null;
    itemCount: number;
    /** Jumlah SKU di Master Data; 0 bila tidak terdaftar. Data lama bisa lebih dari satu. */
    masterSkuCount?: number;
    /** Kasus paketnya, bila semua kedatangannya tidak ditemukan (Issue #85). */
    packageCase?: 'OPEN' | 'CLOSED_LOST' | null;
}

/** Alasan data barang tidak boleh dilengkapi, atau null bila boleh. */
export function itemCompletionBlock(order: CompletionState): string | null {
    if (order.status === 'CANCELLED') return `RMA ${order.rmaNumber} sudah dibatalkan.`;
    if (order.itemCount > 0) return `Data barang RMA ${order.rmaNumber} sudah lengkap. Muat ulang halaman.`;
    if (!order.qcReceivedAt) return `RMA ${order.rmaNumber} belum diterima QC. Scan terima paketnya terlebih dahulu.`;
    if (order.packageCase) return missingPackageLock([{ status: order.packageCase }]);
    if ((order.masterSkuCount ?? 0) > 1) {
        return `Master Data RMA ${order.rmaNumber} berisi ${order.masterSkuCount} SKU, padahal satu RMA hanya untuk satu SKU. Perbaiki lewat import Master Data.`;
    }
    return null;
}
