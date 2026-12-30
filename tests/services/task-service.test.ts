import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TASK_KEYS } from '@/lib/tasks';
import { TaskService } from '@/services/task-service';

/** Isi antrean halaman. Bentuknya sama dengan service aslinya; hanya kolom yang dipakai Task yang diisi. */
const queues = vi.hoisted(() => {
    const names = [
        'getOpenCases', 'getActiveCases', 'getAwaitingQcHandover', 'getAwaitingSince', 'getPendingChecklists', 'getScDiscrepancies',
        'getQueue', 'getScQueue', 'getIncomingPackerManifests', 'getReadyToPackQueue', 'getPackedQueue', 'getUnconfirmedManifests',
        'getOutboundKolis', 'getOutboundHolds', 'getIncomingQcManifests', 'getIncomingReQcManifests', 'getInspectionQueue',
        'getReadyForScHandover', 'getPendingPackingQueue', 'getGradedWaiting',
    ] as const;
    return Object.fromEntries(names.map((n) => [n, vi.fn()])) as Record<(typeof names)[number], ReturnType<typeof vi.fn>>;
});
const groupBy = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({ prisma: { auditLog: { groupBy } } }));
vi.mock('@/services/courier-handover-service', () => ({ CourierHandoverService: queues }));
vi.mock('@/services/inbound-service', () => ({ InboundService: queues }));
vi.mock('@/services/inspection-service', () => ({ InspectionService: queues }));
vi.mock('@/services/investigation-service', () => ({ InvestigationService: queues }));
vi.mock('@/services/outbound-handover-service', () => ({ OutboundHandoverService: queues }));
vi.mock('@/services/packer-service', () => ({ PackerService: queues }));
vi.mock('@/services/putaway-service', () => ({ PutawayService: queues }));
vi.mock('@/services/qc-rejection-service', () => ({ QcRejectionService: queues }));
vi.mock('@/services/rl-instruction-service', () => ({ RlInstructionService: queues }));
vi.mock('@/services/surat-jalan-print-service', () => ({ SuratJalanPrintService: queues }));
vi.mock('@/services/warehouse-handover-service', () => ({ WarehouseHandoverService: queues }));

const at = (day: number) => new Date(Date.UTC(2026, 11, day));

beforeEach(() => {
    for (const load of Object.values(queues)) load.mockReset().mockResolvedValue([]);
    groupBy.mockReset().mockResolvedValue([]);
});

/** Baris yang tampil untuk satu peran: `KUNCI` ke [jumlah, paling lama, rincian]. */
async function rows(role: string) {
    const groups = await TaskService.getGroups(role);
    return Object.fromEntries(groups.flatMap((g) => g.tasks).map((t) => [t.key, [t.count, t.oldest, ...t.notes]]));
}

describe('TaskService: hanya yang bisa dikerjakan sekarang (Issue #117)', () => {
    it('Inbound menyebut paket yang ditolak QC dan perlu dicari', async () => {
        queues.getAwaitingQcHandover.mockResolvedValue([
            { handoverAt: at(20), rejectedAt: at(24) },
            { handoverAt: at(22), rejectedAt: null },
        ]);
        expect(await rows('OPERATOR')).toEqual({ INBOUND_HANDOVER: [2, at(22), '1 ditolak QC dan perlu dicari'] });
    });

    it('barang yang belum dinilai QC tidak dihitung di Putaway', async () => {
        queues.getQueue.mockResolvedValue([{ graded: true, receivedAt: at(3) }, { graded: false, receivedAt: at(1) }]);
        expect(await rows('OPERATOR')).toEqual({ PUTAWAY: [1, at(3)] });
    });

    it('tiket baru dan tiket siap dikerjakan dipisah; yang barangnya tidak di rak tidak ikut', async () => {
        const ticket = { type: 'RE_QC', status: 'IN_PROGRESS', sentToQcAt: null, inStorage: true, createdAt: at(1), readySince: at(4) };
        queues.getScQueue.mockResolvedValue([
            { ...ticket, status: 'OPEN' },
            ticket,
            { ...ticket, inStorage: false },
            { ...ticket, sentToQcAt: at(5), inStorage: false },
        ]);
        expect(await rows('OPERATOR')).toEqual({ TICKET_NEW: [1, at(1)], TICKET_READY: [1, at(4)] });
    });

    it('koli yang tertahan tidak dihitung sebagai siap diserahkan ke kurir', async () => {
        queues.getOutboundKolis.mockResolvedValue([
            { blockReason: null, receivedAt: at(6) },
            { blockReason: 'Belum ditimbang.', receivedAt: at(2) },
        ]);
        expect(await rows('OPERATOR')).toEqual({ COURIER_HANDOVER: [1, at(6)] });
    });

    it('HOLD pindah dari RL ke Operator setelah instruksi kirim dibuat', async () => {
        const held = (type: string | null) => ({ outboundHoldAt: at(10), instructions: type ? [{ type, createdAt: at(12) }] : [] });
        queues.getOutboundHolds.mockResolvedValue([held(null), held('RELOCATION')]);
        queues.getGradedWaiting.mockResolvedValue([
            { held: true, rejectedBySc: false, since: at(10) },
            { held: false, rejectedBySc: true, since: at(11) },
        ]);
        expect(await rows('OPERATOR')).toEqual({});
        expect(await rows('REVERSE_LOGISTIC')).toEqual({
            RL_WAITING: [2, at(10), '1 sedang HOLD', '1 tiketnya ditolak SC'],
            RL_HOLD_MISMATCH: [1, at(12)],
        });

        queues.getOutboundHolds.mockResolvedValue([held('SEND_TO_CUSTOMER')]);
        queues.getGradedWaiting.mockResolvedValue([]);
        expect(await rows('OPERATOR')).toEqual({ HOLD_RELEASE: [1, at(12)] });
        expect(await rows('REVERSE_LOGISTIC')).toEqual({});
    });

    it('investigasi masuk ke yang harus bergerak', async () => {
        const base = { status: 'OPEN', rootCause: null, openedAt: at(1), updatedAt: at(9) };
        queues.getActiveCases.mockResolvedValue([
            { ...base, source: 'PICKING' },
            { ...base, source: 'PACKER' },
            { ...base, source: 'PACKER', rootCause: 'QC_INPUT_ERROR' },
            { ...base, source: 'QC', status: 'PENDING_BAC', rootCause: 'NOT_FOUND' },
        ]);
        expect(await rows('OPERATOR')).toEqual({ MISSING_ON_RACK: [1, at(1)] });
        expect(await rows('QC_INSPECTOR')).toEqual({ QC_INVESTIGATION: [1, at(1)] });
        expect(await rows('WAREHOUSE_LEAD')).toEqual({
            BAC_NUMBER: [1, at(9)], MISSING_ON_RACK: [1, at(1)], QC_INVESTIGATION: [1, at(1)],
        });
    });

    it('QC: paket yang belum di-scan dihitung per paket, manifest yang tinggal ditutup per manifest', async () => {
        const manifest = { createdAt: at(1), completedAt: null, returnOrders: [] };
        queues.getIncomingQcManifests.mockResolvedValue([
            { ...manifest, returnShipments: [{ qcReceivedAt: null }, { qcReceivedAt: null }, { qcReceivedAt: at(2) }] },
            { ...manifest, returnShipments: [{ qcReceivedAt: at(2) }, { qcReceivedAt: at(3) }] },
        ]);
        queues.getIncomingReQcManifests.mockResolvedValue([
            { ...manifest, createdAt: at(5), reQc: true, returnShipments: [{ qcReceivedAt: null }, { qcReceivedAt: null, missing: true }] },
        ]);
        expect(await rows('QC_INSPECTOR')).toEqual({ QC_SCAN: [3, at(1)], QC_COMPLETE: [1, at(3)] });
    });

    it('barang yang pernah dikembalikan Packer menunggu lagi sejak investigasinya selesai', async () => {
        queues.getPendingPackingQueue.mockResolvedValue([
            { dispositionActions: [{ executedAt: at(3) }], investigations: [{ resolvedAt: at(8) }] },
        ]);
        expect(await rows('QC_INSPECTOR')).toEqual({ QC_TO_PACKER: [1, at(8)] });
    });
});

describe('TaskService: angka di menu', () => {
    it('Lead hanya menghitung keputusan, dan antrean peran lain tidak ikut dibaca', async () => {
        queues.getOpenCases.mockResolvedValue([
            { status: 'OPEN', rejectedAt: at(1), shipment: { qcHandoverAt: null } },
            { status: 'OPEN', rejectedAt: at(1), shipment: { qcHandoverAt: at(2) } },
        ]);
        queues.getPackedQueue.mockResolvedValue([{ packedAt: at(1) }]);
        expect(await TaskService.countForMenu('WAREHOUSE_LEAD')).toBe(1);
        expect(queues.getPackedQueue).not.toHaveBeenCalled();
        expect(await TaskService.countForMenu('OPERATOR')).toBe(1);
        expect(await TaskService.countForMenu('QC_INSPECTOR')).toBe(0);
    });

    it('peran yang tidak dikenal tidak membaca antrean apa pun', async () => {
        expect(await TaskService.countForMenu(null)).toBe(0);
        expect(await TaskService.getGroups('ADMIN')).toEqual([]);
        for (const load of Object.values(queues)) expect(load).not.toHaveBeenCalled();
    });

    it('setiap pekerjaan punya sumber data', async () => {
        const loaded = await TaskService.loadQueues(TASK_KEYS);
        expect(Object.keys(loaded).sort()).toEqual([...TASK_KEYS].sort());
    });
});

describe('TaskService: Selesai Hari Ini (Issue #127)', () => {
    // 28 Desember pukul 02:00 WIB masih tanggal 27 di UTC.
    const now = new Date('2026-12-27T19:00:00Z');

    it('dihitung sejak 00:00 WIB, hanya dari akun dengan peran itu', async () => {
        groupBy.mockResolvedValue([{ action: 'QC_INSPECTION_COMPLETED', entityId: 'a' }, { action: 'HANDOVER_TO_PACKER', entityId: 'a' }]);
        expect(await TaskService.countFinishedToday('QC_INSPECTOR', now)).toBe(2);
        const { by, where } = groupBy.mock.calls[0][0];
        expect(by).toEqual(['action', 'entityId']);
        expect(where.performedAt).toEqual({ gte: new Date('2026-12-27T17:00:00Z') });
        expect(where.performedBy).toEqual({ role: 'QC_INSPECTOR' });
    });

    it('Lead menghitung semua peran, dan peran yang tidak dikenal tidak membaca audit log', async () => {
        await TaskService.countFinishedToday('WAREHOUSE_LEAD', now);
        expect(groupBy.mock.calls[0][0].where).not.toHaveProperty('performedBy');
        groupBy.mockClear();
        expect(await TaskService.countFinishedToday('ADMIN', now)).toBe(0);
        expect(await TaskService.countFinishedToday(null, now)).toBe(0);
        expect(groupBy).not.toHaveBeenCalled();
    });
});
