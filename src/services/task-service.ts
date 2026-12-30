/**
 * Pekerjaan yang menunggu tiap peran (Issue #117). Dibaca dari antrean yang sama dengan halaman tujuannya,
 * jadi service ini tidak punya aturan antrean sendiri.
 */
import { prisma } from '@/lib/prisma';
import { latestOf } from '@/lib/age';
import { investigationDesk } from '@/lib/investigation';
import { pendingQcEntries } from '@/lib/qc-queue';
import { awaitingScanRows, isReadyToComplete } from '@/lib/qc-receive';
import { isAwaitingDecision } from '@/lib/qc-rejection';
import { evaluateOutboundRelease, isTicketReady } from '@/lib/rl-instruction';
import {
    buildTaskGroups,
    countOwnTasks,
    finishedWork,
    ownTasks,
    visibleTasks,
    type TaskGroup,
    type TaskKey,
    type TaskQueue,
    type TaskQueues,
} from '@/lib/tasks';
import { startOfWibDay } from '@/lib/wib';
import { CourierHandoverService } from '@/services/courier-handover-service';
import { InboundService } from '@/services/inbound-service';
import { InspectionService } from '@/services/inspection-service';
import { InvestigationService } from '@/services/investigation-service';
import { OutboundHandoverService } from '@/services/outbound-handover-service';
import { PackerService } from '@/services/packer-service';
import { PutawayService } from '@/services/putaway-service';
import { QcRejectionService } from '@/services/qc-rejection-service';
import { RlInstructionService } from '@/services/rl-instruction-service';
import { SuratJalanPrintService } from '@/services/surat-jalan-print-service';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';

const queue = <T>(rows: T[], since: (row: T) => Date | null, notes: string[] = []): TaskQueue => ({
    since: rows.map(since),
    notes,
});

/** Rincian yang jumlahnya nol tidak disebut. */
const note = (count: number, text: string) => (count > 0 ? [`${count} ${text}`] : []);

/** Satu pembacaan data untuk satu atau beberapa pekerjaan. */
const source = <K extends TaskKey>(keys: K[], load: () => Promise<Record<K, TaskQueue>>) => ({
    keys: keys as TaskKey[],
    load: load as () => Promise<TaskQueues>,
});

const SOURCES = [
    source(['REJECTION_DECISION'], async () => ({
        REJECTION_DECISION: queue((await QcRejectionService.getOpenCases()).filter(isAwaitingDecision), (c) => c.rejectedAt),
    })),
    source(['BAC_NUMBER', 'MISSING_ON_RACK', 'QC_INVESTIGATION'], async () => {
        const cases = await InvestigationService.getActiveCases();
        const at = (desk: ReturnType<typeof investigationDesk>) => cases.filter((c) => investigationDesk(c) === desk);
        return {
            // Tidak ada waktu khusus saat barang dinyatakan tidak ditemukan; perubahan terakhir kasusnya adalah itu.
            BAC_NUMBER: queue(at('LEAD'), (c) => c.updatedAt),
            MISSING_ON_RACK: queue(at('SC'), (c) => c.openedAt),
            QC_INVESTIGATION: queue(at('QC'), (c) => c.openedAt),
        };
    }),
    source(['INBOUND_HANDOVER'], async () => {
        const packages = await InboundService.getAwaitingQcHandover();
        const rejected = packages.filter((p) => p.rejectedAt).length;
        return {
            INBOUND_HANDOVER: queue(packages, (p) => p.rejectedAt ?? p.handoverAt, note(rejected, 'ditolak QC dan perlu dicari')),
        };
    }),
    source(['PRINT_SLIP'], async () => ({
        PRINT_SLIP: queue(await SuratJalanPrintService.getAwaitingSince(), (since) => since),
    })),
    source(['SC_CHECKLIST'], async () => ({
        SC_CHECKLIST: queue(await WarehouseHandoverService.getPendingChecklists(), (m) => m.createdAt),
    })),
    source(['SC_DISCREPANCY'], async () => ({
        SC_DISCREPANCY: queue(await WarehouseHandoverService.getScDiscrepancies(), (o) => o.heldAt),
    })),
    source(['PUTAWAY'], async () => ({
        PUTAWAY: queue((await PutawayService.getQueue()).filter((i) => i.graded), (i) => i.receivedAt),
    })),
    source(['TICKET_NEW', 'TICKET_READY'], async () => {
        const tickets = await RlInstructionService.getScQueue();
        return {
            TICKET_NEW: queue(tickets.filter((t) => t.status === 'OPEN'), (t) => t.createdAt),
            TICKET_READY: queue(tickets.filter(isTicketReady), (t) => t.readySince),
        };
    }),
    source(['PACKER_RECEIPT'], async () => ({
        PACKER_RECEIPT: queue(await PackerService.getIncomingPackerManifests(), (m) => m.createdAt),
    })),
    source(['PACKING'], async () => ({
        PACKING: queue(await PackerService.getReadyToPackQueue(), (i) => i.packerReceivedAt),
    })),
    source(['PACKED'], async () => ({
        PACKED: queue(await PackerService.getPackedQueue(), (i) => i.packedAt),
    })),
    source(['OUTBOUND_RECEIPT'], async () => ({
        OUTBOUND_RECEIPT: queue(await OutboundHandoverService.getUnconfirmedManifests(), (m) => m.createdAt),
    })),
    source(['COURIER_HANDOVER'], async () => ({
        COURIER_HANDOVER: queue((await CourierHandoverService.getOutboundKolis()).filter((k) => !k.blockReason), (k) => k.receivedAt),
    })),
    source(['HOLD_RELEASE', 'RL_HOLD_MISMATCH'], async () => {
        const holds = (await OutboundHandoverService.getOutboundHolds()).map((item) => ({
            outcome: evaluateOutboundRelease(item.instructions[0]?.type ?? null).outcome,
            since: latestOf(item.outboundHoldAt, item.instructions[0]?.createdAt),
        }));
        return {
            HOLD_RELEASE: queue(holds.filter((h) => h.outcome === 'OK'), (h) => h.since),
            RL_HOLD_MISMATCH: queue(holds.filter((h) => h.outcome === 'HOLD_MISMATCH'), (h) => h.since),
        };
    }),
    source(['QC_SCAN', 'QC_COMPLETE'], async () => {
        const [fromInbound, fromSc] = await Promise.all([
            InspectionService.getIncomingQcManifests({ openOnly: true }),
            InspectionService.getIncomingReQcManifests({ openOnly: true }),
        ]);
        return {
            QC_SCAN: queue(
                [...fromInbound, ...fromSc].flatMap((m) => awaitingScanRows(m).map(() => m.createdAt)),
                (since) => since
            ),
            QC_COMPLETE: queue(fromInbound.filter(isReadyToComplete), (m) =>
                latestOf(m.createdAt, ...[...m.returnShipments, ...m.returnOrders].map((p) => p.qcReceivedAt))
            ),
        };
    }),
    source(['QC_QUEUE'], async () => ({
        QC_QUEUE: queue((await InspectionService.getInspectionQueue()).flatMap((o) => pendingQcEntries(o)), (e) => e.waitingSince),
    })),
    source(['QC_TO_SC'], async () => ({
        QC_TO_SC: queue(await WarehouseHandoverService.getReadyForScHandover(), (o) => o.inspectedAt),
    })),
    source(['QC_TO_PACKER'], async () => ({
        QC_TO_PACKER: queue(await PackerService.getPendingPackingQueue(), (i) =>
            latestOf(i.dispositionActions[0]?.executedAt, i.investigations[0]?.resolvedAt)
        ),
    })),
    source(['RL_WAITING'], async () => {
        const items = await RlInstructionService.getGradedWaiting();
        return {
            RL_WAITING: queue(items, (i) => i.since, [
                ...note(items.filter((i) => i.held).length, 'sedang HOLD'),
                ...note(items.filter((i) => i.rejectedBySc).length, 'tiketnya ditolak SC'),
            ]),
        };
    }),
];

type Role = string | null | undefined;

export class TaskService {
    /** Antrean untuk pekerjaan yang diminta saja. */
    static async loadQueues(keys: TaskKey[]): Promise<TaskQueues> {
        const needed = SOURCES.filter((s) => s.keys.some((key) => keys.includes(key)));
        return Object.assign({}, ...(await Promise.all(needed.map((s) => s.load()))));
    }

    /** Isi halaman Task. `role` selalu dari sesi, bukan dari permintaan. */
    static async getGroups(role: Role): Promise<TaskGroup[]> {
        return buildTaskGroups(role, await this.loadQueues(visibleTasks(role)));
    }

    /**
     * Pekerjaan yang diselesaikan peran ini sejak 00:00 WIB (Issue #127). Aksi yang sama pada data yang sama
     * dihitung sekali, jadi edit hasil QC tidak menambah angka.
     */
    static async countFinishedToday(role: Role, now: Date = new Date()): Promise<number> {
        const { actions, role: performerRole } = finishedWork(role);
        if (actions.length === 0) return 0;
        const finished = await prisma.auditLog.groupBy({
            by: ['action', 'entityId'],
            where: {
                action: { in: actions },
                performedAt: { gte: startOfWibDay(now) },
                ...(performerRole ? { performedBy: { role: performerRole } } : {}),
            },
        });
        return finished.length;
    }

    /** Angka di menu Task. */
    static async countForMenu(role: Role): Promise<number> {
        return countOwnTasks(role, await this.loadQueues(ownTasks(role)));
    }
}
