/** Aturan arsip dan perubahan hasil QC (Issue #69). Murni, aman di client. */
import { z } from 'zod';
import { allowsReQc, type InvestigationSource, type InvestigationState } from '@/lib/investigation';

export interface QcEditState {
    packingStatus: string;
    packerHandoverManifestId: string | null;
    outboundReleasedAt: Date | null;
    /** Investigasi yang masih berjalan atau berakhir hilang. */
    investigation: (InvestigationState & { source?: InvestigationSource }) | null;
    /** Serah terima ke SC untuk kedatangan yang hasilnya diubah. */
    scHandover: {
        warehouseHandoverAt: Date | null;
        warehouseReceivedAt: Date | null;
        scValidationStatus: string;
    } | null;
}

/** Alasan hasil QC tidak boleh diubah, atau null bila boleh. */
export function qcEditLock(s: QcEditState): string | null {
    if (s.investigation?.status === 'CLOSED_LOST') return 'Barang sudah dinyatakan hilang (BAC).';
    if (s.investigation && (s.investigation.source ?? 'PACKER') !== 'PACKER') {
        return 'Barang sedang dicari karena tidak ditemukan. Kasusnya ada di QC Handover, tab Investigasi.';
    }
    if (s.investigation) {
        return allowsReQc(s.investigation)
            ? null
            : 'Barang sedang diinvestigasi. Pilih "Salah input Action — revisi QC" di Investigasi terlebih dahulu.';
    }
    if (s.outboundReleasedAt) return 'Barang sudah keluar gudang.';
    if (s.packingStatus !== 'NOT_APPLICABLE' && s.packerHandoverManifestId) return 'Barang sudah masuk manifest Packer.';
    // Ship-out yang belum masuk manifest Packer masih dipegang QC.
    if (s.packingStatus !== 'NOT_APPLICABLE' || !s.scHandover) return null;

    if (s.scHandover.scValidationStatus === 'DISCREPANCY') return null;
    if (s.scHandover.warehouseReceivedAt || s.scHandover.scValidationStatus === 'MATCHED') return 'Barang sudah diterima Stock Control. Gunakan tiket QC Ulang dari RL.';
    if (s.scHandover.warehouseHandoverAt) return 'Barang sudah diserahkan ke Stock Control dan menunggu checklist.';
    return null;
}

type LinkedItem = { id: string; previousItemId: string | null; mergedIntoId: string | null };

/** Tanpa barang yang sudah digantikan kedatangan baru (tukar guling, atau balik dari SC / MP) atau disatukan lewat QC ulang. */
export function currentItems<T extends LinkedItem>(items: T[]): T[] {
    const replaced = new Set(items.map((i) => i.previousItemId));
    return items.filter((i) => !replaced.has(i.id) && !i.mergedIntoId);
}

/** Barang yang sudah diwakili barang lain ditaruh di akhir, supaya form QC membuka barang yang masih ada. */
export function currentItemsFirst<T extends LinkedItem>(items: T[]): T[] {
    const current = new Set(currentItems(items));
    return [...current, ...items.filter((i) => !current.has(i))];
}

const isoDate = z.iso.date('Format tanggal harus YYYY-MM-DD.').optional();
const dateRangeSchema = z
    .object({ from: isoDate, to: isoDate })
    .refine((r) => !r.from || !r.to || r.from <= r.to, 'Tanggal awal tidak boleh melewati tanggal akhir.');

/** Batas [gte, lt) dalam UTC untuk tanggal WIB inklusif. Sisi yang kosong tidak dibatasi. */
export function parseInspectedRange(from: string, to: string): { gte?: Date; lt?: Date } {
    const parsed = dateRangeSchema.safeParse({ from: from || undefined, to: to || undefined });
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    const startOf = (date: string) => new Date(`${date}T00:00:00+07:00`);
    return {
        ...(parsed.data.from ? { gte: startOf(parsed.data.from) } : {}),
        ...(parsed.data.to ? { lt: new Date(startOf(parsed.data.to).getTime() + 86_400_000) } : {}),
    };
}

/** Pola ILIKE "mengandung", dengan karakter khusus pencarian diperlakukan sebagai teks biasa. */
export const containsPattern = (query: string) => `%${query.replace(/[\\%_]/g, '\\$&')}%`;
