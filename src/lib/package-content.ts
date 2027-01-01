/** Isi paket susulan (Issue #139). Murni, aman di client. */
import { arrivalLabel, type ArrivalRef } from '@/lib/qc-form-name';

export const PACKAGE_CONTENTS = ['MAIN_PRODUCT', 'ACCESSORY', 'OTHER'] as const;
export type PackageContent = (typeof PACKAGE_CONTENTS)[number];

export const PACKAGE_CONTENT_LABELS: Record<PackageContent, string> = {
    MAIN_PRODUCT: 'Produk utama',
    ACCESSORY: 'Kelengkapan',
    OTHER: 'Lainnya',
};

/** Kolom barang yang dibutuhkan `originLabel`, untuk dipakai di query. */
export const originSelect = { packageContent: true, arrival: { select: { shipmentType: true, shipmentSeq: true } } } as const;

export interface ItemOrigin {
    packageContent: PackageContent | null;
    arrival: ArrivalRef | null;
}

/** Keterangan di samping No RMA untuk barang dari paket susulan, atau null. Tanpa ini charger bisa terbaca sebagai satu unit produk. */
export const originLabel = ({ packageContent, arrival }: ItemOrigin): string | null =>
    packageContent && [arrival && arrivalLabel(arrival), PACKAGE_CONTENT_LABELS[packageContent]].filter(Boolean).join(' · ');
