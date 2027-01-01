import { describe, it, expect } from 'vitest';
import { isItemFinished, isAlreadyStored, type SettlementItem } from '@/lib/order-settlement';

const at = (h: number) => new Date(Date.UTC(2026, 11, 24, h));
const item = (over: Partial<SettlementItem> = {}): SettlementItem => ({
    packingStatus: 'NOT_APPLICABLE',
    currentBinId: null,
    outboundReleasedAt: null,
    dispositionActions: [],
    ...over,
});
const stored = item({ currentBinId: 'bin', dispositionActions: [{ actionType: 'RESTOCK', executedAt: at(2) }] });

describe('isItemFinished', () => {
    it('selesai bila tersimpan lewat Stock Control', () => {
        expect(isItemFinished(stored)).toBe(true);
    });

    it('selesai bila sudah keluar gudang', () => {
        expect(isItemFinished(item({ packingStatus: 'HANDED_TO_OUTBOUND', outboundReleasedAt: at(3) }))).toBe(true);
    });

    it('selesai bila sudah disatukan dengan barang lain lewat QC ulang (Issue #139)', () => {
        expect(isItemFinished(item({ mergedIntoId: 'i1' }))).toBe(true);
    });

    it('selesai bila dinyatakan hilang', () => {
        expect(isItemFinished(item({ investigations: [{ status: 'CLOSED_LOST' }] }))).toBe(true);
    });

    it('belum selesai bila masih di bin staging tanpa disposisi', () => {
        expect(isItemFinished(item({ currentBinId: 'staging' }))).toBe(false);
    });

    it('belum selesai bila ship-out masih di gudang', () => {
        const shipOut = item({
            packingStatus: 'PENDING_PACKING',
            currentBinId: 'bin',
            dispositionActions: [{ actionType: 'RETURN_TO_MERCHANT', executedAt: at(2) }],
        });
        expect(isItemFinished(shipOut)).toBe(false);
    });

    it('belum selesai bila keputusan ship-out dicabut dan belum disimpan SC', () => {
        const revoked = item({
            currentBinId: 'staging',
            dispositionActions: [{ actionType: 'RETURN_TO_CUSTOMER', executedAt: at(2) }],
        });
        expect(isItemFinished(revoked)).toBe(false);
    });

    it('belum selesai bila dinilai lagi setelah disimpan, sampai disimpan ulang', () => {
        const again = { ...stored, inspectionRecords: [{ inspectedAt: at(3) }] };
        expect(isItemFinished(again)).toBe(false);
        expect(isItemFinished({ ...again, dispositionActions: [{ actionType: 'STORED', executedAt: at(4) }] })).toBe(true);
    });

    it('QC ulang selesai lewat tiketnya, tanpa disposisi baru', () => {
        const reQc = { ...stored, inspectionRecords: [{ inspectedAt: at(3) }] };
        expect(isItemFinished({ ...reQc, instructions: [{ closedAt: at(4) }] })).toBe(true);
        // Tiket lama tidak menutup hasil QC yang lebih baru.
        expect(isItemFinished({ ...reQc, instructions: [{ closedAt: at(2) }] })).toBe(false);
    });
});

describe('isAlreadyStored', () => {
    it('menolak disposisi ulang tanpa hasil QC baru', () => {
        expect(isAlreadyStored({ ...stored, inspectionRecords: [{ inspectedAt: at(1) }] })).toBe(true);
    });

    it('mengizinkan disposisi ulang setelah QC ulang', () => {
        expect(isAlreadyStored({ ...stored, inspectionRecords: [{ inspectedAt: at(3) }] })).toBe(false);
    });
});
