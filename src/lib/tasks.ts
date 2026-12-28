/** Halaman Task: pekerjaan yang menunggu tiap peran (Issue #117). Murni, tanpa akses database. */
import { oldestOf } from '@/lib/age';
import { ROLE_NAMES } from '@/lib/permissions';
import type { UserRole } from '@/types/domain';

/** Setengah dari batas 1 menit, supaya satu permintaan yang gagal masih terkejar. */
export const TASK_POLL_MS = 30_000;

/** Peran yang mengerjakan. Operator dibagi per area karena keempatnya memakai peran yang sama. */
const GROUPS = {
    DECISION: { role: 'WAREHOUSE_LEAD', area: 'Perlu keputusan' },
    INBOUND: { role: 'OPERATOR', area: 'Inbound' },
    SC: { role: 'OPERATOR', area: 'Stock Control' },
    PACKER: { role: 'OPERATOR', area: 'Packer' },
    OUTBOUND: { role: 'OPERATOR', area: 'Outbound' },
    QC: { role: 'QC_INSPECTOR', area: null },
    RL: { role: 'REVERSE_LOGISTIC', area: null },
} as const satisfies Record<string, { role: UserRole; area: string | null }>;
export type TaskGroupKey = keyof typeof GROUPS;

interface TaskDefinition {
    group: TaskGroupKey;
    label: string;
    unit: string;
    /** Tab tempat pekerjaannya diselesaikan. */
    href: string;
}

/** Urutannya mengikuti alur barang, dan urutan ini yang tampil di halaman. */
export const TASKS = {
    REJECTION_DECISION: { group: 'DECISION', label: 'Ditolak QC', unit: 'kasus', href: '/inbound?tab=qc_rejections' },
    BAC_NUMBER: { group: 'DECISION', label: 'Menunggu nomor BAC', unit: 'kasus', href: '/qc-handover?lane=INVESTIGATION&case=PENDING_BAC' },

    INBOUND_HANDOVER: { group: 'INBOUND', label: 'Paket belum diserahkan ke QC', unit: 'paket', href: '/inbound?tab=received_packages' },
    PRINT_SLIP: { group: 'INBOUND', label: 'Surat jalan belum dicetak', unit: 'surat jalan', href: '/manifests?tab=inbound-qc' },

    SC_CHECKLIST: { group: 'SC', label: 'Checklist SC', unit: 'manifest', href: '/qc-handover?lane=SC&sc=VALIDATE' },
    SC_DISCREPANCY: { group: 'SC', label: 'Selisih', unit: 'RMA', href: '/qc-handover?lane=SC&sc=DISCREPANCY' },
    PUTAWAY: { group: 'SC', label: 'Putaway', unit: 'barang', href: '/putaway' },
    TICKET_NEW: { group: 'SC', label: 'Tiket baru dari RL', unit: 'tiket', href: '/sc-tickets' },
    TICKET_READY: { group: 'SC', label: 'Tiket siap dikerjakan', unit: 'tiket', href: '/sc-tickets' },
    MISSING_ON_RACK: { group: 'SC', label: 'Barang tidak ada di rak', unit: 'barang', href: '/qc-handover?lane=INVESTIGATION&case=OPEN' },

    PACKER_RECEIPT: { group: 'PACKER', label: 'Terima barang', unit: 'manifest', href: '/packer?tab=incoming' },
    PACKING: { group: 'PACKER', label: 'Siap dikemas', unit: 'barang', href: '/packer?tab=ready-to-pack' },
    PACKED: { group: 'PACKER', label: 'Serahkan ke Outbound', unit: 'barang', href: '/packer?tab=packed' },

    OUTBOUND_RECEIPT: { group: 'OUTBOUND', label: 'Terima dari Packer', unit: 'manifest', href: '/outbound?tab=receive' },
    COURIER_HANDOVER: { group: 'OUTBOUND', label: 'Serahkan ke kurir', unit: 'koli', href: '/outbound?tab=courier' },
    HOLD_RELEASE: { group: 'OUTBOUND', label: 'HOLD bisa dilepas', unit: 'barang', href: '/outbound-holds' },

    QC_SCAN: { group: 'QC', label: 'Scan terima paket', unit: 'paket', href: '/inspection?tab=MANIFEST' },
    QC_COMPLETE: { group: 'QC', label: 'Tekan Selesai Terima', unit: 'manifest', href: '/inspection?tab=MANIFEST' },
    QC_QUEUE: { group: 'QC', label: 'Pending QC Queue', unit: 'paket', href: '/inspection?tab=PENDING' },
    QC_TO_SC: { group: 'QC', label: 'Serahkan ke SC', unit: 'RMA', href: '/qc-handover?lane=SC&sc=READY' },
    QC_TO_PACKER: { group: 'QC', label: 'Serahkan ke Packer', unit: 'barang', href: '/qc-handover?lane=PACKER&packer=READY' },
    QC_INVESTIGATION: { group: 'QC', label: 'Investigasi', unit: 'kasus', href: '/qc-handover?lane=INVESTIGATION&case=OPEN' },

    RL_WAITING: { group: 'RL', label: 'Belum ada instruksi', unit: 'barang', href: '/reverse-logistic?tab=waiting&qc=GRADED' },
    RL_HOLD_MISMATCH: { group: 'RL', label: 'HOLD dengan instruksi bukan pengiriman', unit: 'barang', href: '/reverse-logistic?tab=tickets' },
} as const satisfies Record<string, TaskDefinition>;
export type TaskKey = keyof typeof TASKS;
export const TASK_KEYS = Object.keys(TASKS) as TaskKey[];

/** Isi satu antrean yang bisa dikerjakan sekarang. */
export interface TaskQueue {
    /** Satu nilai per pekerjaan: sejak kapan menunggu, atau null bila waktunya tidak tercatat. */
    since: (Date | null)[];
    /** Rincian tambahan, misalnya "2 sedang HOLD". */
    notes?: string[];
}
export type TaskQueues = Partial<Record<TaskKey, TaskQueue>>;

type Role = string | null | undefined;
/** Lead memutuskan kasus dan memantau pekerjaan peran lain. */
const isLead = (role: Role) => role === 'WAREHOUSE_LEAD' || role === 'SUPER_ADMIN';

export const visibleTasks = (role: Role): TaskKey[] =>
    TASK_KEYS.filter((key) => isLead(role) || GROUPS[TASKS[key].group].role === role);

/** Yang dihitung di menu: hanya pekerjaan peran itu sendiri, bukan yang dipantau. */
export const ownTasks = (role: Role): TaskKey[] =>
    isLead(role) ? TASK_KEYS.filter((key) => TASKS[key].group === 'DECISION') : visibleTasks(role);

export interface TaskRow {
    key: TaskKey;
    label: string;
    count: number;
    unit: string;
    href: string;
    notes: string[];
    oldest: Date | null;
}
export interface TaskGroup {
    key: TaskGroupKey;
    title: string;
    tasks: TaskRow[];
}

function groupTitle(key: TaskGroupKey, role: Role): string {
    const { role: owner, area } = GROUPS[key];
    if (key === 'DECISION') return area ?? '';
    return [isLead(role) || !area ? ROLE_NAMES[owner] : null, area].filter(Boolean).join(' · ');
}

const hasWork = (queues: TaskQueues, key: TaskKey) => (queues[key]?.since.length ?? 0) > 0;

/** Isi halaman Task. Pekerjaan dan kelompok yang kosong tidak ikut. */
export function buildTaskGroups(role: Role, queues: TaskQueues): TaskGroup[] {
    const rows = visibleTasks(role).filter((key) => hasWork(queues, key));
    return (Object.keys(GROUPS) as TaskGroupKey[])
        .map((group) => ({
            key: group,
            title: groupTitle(group, role),
            tasks: rows
                .filter((key) => TASKS[key].group === group)
                .map((key) => {
                    const { label, unit, href } = TASKS[key];
                    const { since, notes = [] } = queues[key]!;
                    return { key, label, unit, href, count: since.length, notes, oldest: oldestOf(since) };
                }),
        }))
        .filter((group) => group.tasks.length > 0);
}

/** Angka di menu: banyaknya baris pekerjaan, bukan jumlah barangnya. */
export const countOwnTasks = (role: Role, queues: TaskQueues): number =>
    ownTasks(role).filter((key) => hasWork(queues, key)).length;
