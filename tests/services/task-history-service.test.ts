import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskHistoryService } from '@/services/task-history-service';

const queryRaw = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({ prisma: { $queryRaw: queryRaw } }));

const now = new Date('2026-12-30T03:00:00Z');
/** Semua nilai yang dikirim ke query, termasuk yang ada di potongan SQL di dalamnya. */
const sentValues = () =>
    queryRaw.mock.calls[0].slice(1).flatMap((v: unknown) => (v && typeof v === 'object' && 'values' in v ? (v.values as unknown[]) : [v]));

beforeEach(() => {
    queryRaw.mockReset().mockResolvedValue([]);
});

describe('TaskHistoryService (Issue #129)', () => {
    it('memberi nama tiap baris menurut aksinya', async () => {
        const row = { personId: 'qc-1', person: 'Dewi', manifestNumber: 'WHM-1', rmaNumbers: ['RMA-1', 'RMA-2'], finishedAt: now };
        queryRaw.mockResolvedValue([{ ...row, action: 'HANDOVER_TO_STOCK_CONTROL' }]);
        expect(await TaskHistoryService.getRecent('QC_INSPECTOR', now)).toEqual([
            { ...row, action: 'HANDOVER_TO_STOCK_CONTROL', label: 'Barang diserahkan ke SC' },
        ]);
    });

    it('dibatasi ke aksi dan akun peran itu; Lead tidak dibatasi perannya', async () => {
        await TaskHistoryService.getRecent('QC_INSPECTOR', now);
        expect(sentValues()).toEqual(expect.arrayContaining(['QC_INSPECTION_COMPLETED', 'QC_INSPECTOR']));
        expect(sentValues()).not.toContain('ITEM_PACKED');

        queryRaw.mockClear();
        await TaskHistoryService.getRecent('WAREHOUSE_LEAD', now);
        expect(sentValues()).toEqual(expect.arrayContaining(['QC_INSPECTION_COMPLETED', 'ITEM_PACKED']));
        expect(sentValues()).not.toContain('WAREHOUSE_LEAD');
    });

    it('peran yang tidak dikenal tidak membaca audit log', async () => {
        expect(await TaskHistoryService.getRecent('ADMIN', now)).toEqual([]);
        expect(await TaskHistoryService.getRecent(null, now)).toEqual([]);
        expect(queryRaw).not.toHaveBeenCalled();
    });
});
