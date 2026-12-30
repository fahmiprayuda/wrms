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
    /** Apa yang dikerjakan, satu kalimat. */
    description: string;
    /** Tab tempat pekerjaannya diselesaikan. */
    href: string;
    /** Aksi di audit log yang menyelesaikan pekerjaan ini. Dipakai menghitung Selesai Hari Ini (Issue #127). */
    finishedBy: readonly string[];
}

/** Urutannya mengikuti alur barang. Di halaman, yang paling lama menunggu naik ke atas kelompoknya. */
export const TASKS = {
    REJECTION_DECISION: {
        group: 'DECISION', label: 'Ditolak QC', unit: 'kasus',
        description: 'Putuskan paket yang ditolak QC: salah input, belum sampai, atau hilang',
        href: '/inbound?tab=qc_rejections',
        finishedBy: ['QC_REJECTION_SOLVED'],
    },
    BAC_NUMBER: {
        group: 'DECISION', label: 'Menunggu nomor BAC', unit: 'kasus',
        description: 'Catat nomor BAC untuk barang yang dinyatakan hilang',
        href: '/qc-handover?lane=INVESTIGATION&case=PENDING_BAC',
        finishedBy: ['INVESTIGATION_BAC_RECORDED'],
    },

    INBOUND_HANDOVER: {
        group: 'INBOUND', label: 'Paket belum diserahkan ke QC', unit: 'paket',
        description: 'Pilih petugas QC penerima, lalu serahkan paket dari kurir',
        href: '/inbound?tab=received_packages',
        finishedBy: ['HANDOVER_TO_QC'],
    },
    PRINT_SLIP: {
        group: 'INBOUND', label: 'Surat jalan belum dicetak', unit: 'surat jalan',
        description: 'Cetak surat jalan yang sudah selesai diterima QC',
        href: '/manifests?tab=inbound-qc',
        finishedBy: ['SURAT_JALAN_PRINTED'],
    },

    SC_CHECKLIST: {
        group: 'SC', label: 'Checklist SC', unit: 'manifest',
        description: 'Cocokkan fisik barang dari QC dengan isi manifest',
        href: '/qc-handover?lane=SC&sc=VALIDATE',
        finishedBy: ['SC_CHECKLIST_COMPLETED'],
    },
    SC_DISCREPANCY: {
        group: 'SC', label: 'Selisih', unit: 'RMA',
        description: 'Selesaikan RMA yang fisiknya beda dengan data QC',
        href: '/qc-handover?lane=SC&sc=DISCREPANCY',
        finishedBy: ['SC_DISCREPANCY_RESOLVED'],
    },
    PUTAWAY: {
        group: 'SC', label: 'Putaway', unit: 'barang',
        description: 'Simpan barang yang sudah diterima ke rak',
        href: '/putaway',
        finishedBy: ['DISPOSITION_EXECUTED'],
    },
    TICKET_NEW: {
        group: 'SC', label: 'Tiket baru dari RL', unit: 'tiket',
        description: 'Terima atau tolak permintaan dari Reverse Logistic',
        href: '/sc-tickets',
        finishedBy: ['RL_INSTRUCTION_IN_PROGRESS', 'RL_INSTRUCTION_REJECTED'],
    },
    TICKET_READY: {
        group: 'SC', label: 'Tiket siap dikerjakan', unit: 'tiket',
        description: 'Ambil barang dari rak untuk dikirim, QC Ulang, atau relokasi',
        href: '/sc-tickets',
        finishedBy: ['HANDOVER_TO_PACKER', 'RE_QC_SENT_TO_QC', 'BIN_MOVED'],
    },
    MISSING_ON_RACK: {
        group: 'SC', label: 'Barang tidak ada di rak', unit: 'barang',
        description: 'Cari barang yang tidak ditemukan saat diambil untuk QC Ulang',
        href: '/qc-handover?lane=INVESTIGATION&case=OPEN',
        finishedBy: ['INVESTIGATION_RESOLVED', 'INVESTIGATION_NOT_FOUND'],
    },

    PACKER_RECEIPT: {
        group: 'PACKER', label: 'Terima barang', unit: 'manifest',
        description: 'Cocokkan fisik barang dari QC atau SC, lalu konfirmasi terima',
        href: '/packer?tab=incoming',
        finishedBy: ['PACKER_RECEIPT_CONFIRMED', 'PACKER_RETURNED_TO_QC'],
    },
    PACKING: {
        group: 'PACKER', label: 'Siap dikemas', unit: 'barang',
        description: 'Kemas dan timbang barang yang sudah diterima',
        href: '/packer?tab=ready-to-pack',
        finishedBy: ['ITEM_PACKED'],
    },
    PACKED: {
        group: 'PACKER', label: 'Serahkan ke Outbound', unit: 'barang',
        description: 'Serahkan box yang sudah dikemas ke tim Outbound',
        href: '/packer?tab=packed',
        finishedBy: ['HANDOVER_TO_OUTBOUND'],
    },

    OUTBOUND_RECEIPT: {
        group: 'OUTBOUND', label: 'Terima dari Packer', unit: 'manifest',
        description: 'Konfirmasi terima box dan cek instruksi kirimnya',
        href: '/outbound?tab=receive',
        finishedBy: ['OUTBOUND_RECONCILIATION_COMPLETED'],
    },
    COURIER_HANDOVER: {
        group: 'OUTBOUND', label: 'Serahkan ke kurir', unit: 'koli',
        description: 'Serahkan box yang siap kirim ke kurir',
        href: '/outbound?tab=courier',
        finishedBy: ['HANDOVER_TO_COURIER'],
    },
    HOLD_RELEASE: {
        group: 'OUTBOUND', label: 'HOLD bisa dilepas', unit: 'barang',
        description: 'Lepas HOLD barang yang sudah punya instruksi kirim',
        href: '/outbound-holds',
        finishedBy: ['OUTBOUND_HOLD_RESOLVED'],
    },

    QC_SCAN: {
        group: 'QC', label: 'Scan terima paket', unit: 'paket',
        description: 'Scan setiap paket yang diserahkan Inbound atau SC',
        href: '/inspection?tab=MANIFEST',
        finishedBy: ['QC_MANIFEST_RECEIVED'],
    },
    QC_COMPLETE: {
        group: 'QC', label: 'Tekan Selesai Terima', unit: 'manifest',
        description: 'Tutup serah terima yang semua paketnya sudah di-scan',
        href: '/inspection?tab=MANIFEST',
        finishedBy: ['QC_HANDOVER_COMPLETED'],
    },
    QC_QUEUE: {
        group: 'QC', label: 'Pending QC Queue', unit: 'paket',
        description: 'Periksa kondisi fisik dan kelengkapan, lalu isi hasil QC',
        href: '/inspection?tab=PENDING',
        finishedBy: ['QC_INSPECTION_COMPLETED', 'QC_REINSPECTION_COMPLETED'],
    },
    QC_TO_SC: {
        group: 'QC', label: 'Serahkan ke SC', unit: 'RMA',
        description: 'Serahkan barang yang akan disimpan ke Stock Control',
        href: '/qc-handover?lane=SC&sc=READY',
        finishedBy: ['HANDOVER_TO_STOCK_CONTROL'],
    },
    QC_TO_PACKER: {
        group: 'QC', label: 'Serahkan ke Packer', unit: 'barang',
        description: 'Serahkan barang Send MP atau Send Cust ke Packer',
        href: '/qc-handover?lane=PACKER&packer=READY',
        finishedBy: ['HANDOVER_TO_PACKER'],
    },
    QC_INVESTIGATION: {
        group: 'QC', label: 'Investigasi', unit: 'kasus',
        description: 'Telusuri barang yang ditolak Packer atau tidak ditemukan',
        href: '/qc-handover?lane=INVESTIGATION&case=OPEN',
        finishedBy: ['INVESTIGATION_RESOLVED', 'INVESTIGATION_NOT_FOUND'],
    },

    RL_WAITING: {
        group: 'RL', label: 'Belum ada instruksi', unit: 'barang',
        description: 'Buat instruksi untuk barang yang sudah dinilai QC',
        href: '/reverse-logistic?tab=waiting&qc=GRADED',
        finishedBy: ['RL_INSTRUCTION_CREATED'],
    },
    RL_HOLD_MISMATCH: {
        group: 'RL', label: 'HOLD dengan instruksi bukan pengiriman', unit: 'barang',
        description: 'Ganti instruksinya menjadi pengiriman supaya barang bisa keluar',
        href: '/reverse-logistic?tab=tickets',
        finishedBy: ['RL_INSTRUCTION_CREATED'],
    },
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

/**
 * Yang dihitung sebagai Selesai Hari Ini: aksi audit log dari pekerjaan peran ini, dan peran yang melakukannya.
 * Peran ikut dibatasi karena aksi yang sama bisa dilakukan peran lain, misalnya HANDOVER_TO_PACKER oleh QC dan
 * Operator. `role` null berarti semua peran, untuk Lead.
 */
export const finishedWork = (role: Role): { actions: string[]; role: UserRole | null } => ({
    actions: [...new Set(visibleTasks(role).flatMap((key) => [...TASKS[key].finishedBy]))],
    role: isLead(role) ? null : (role as UserRole),
});

export interface TaskRow {
    key: TaskKey;
    label: string;
    description: string;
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

/** Yang waktunya tidak tercatat di bawah; yang sama lamanya tetap mengikuti alur barang. */
const byOldest = (a: TaskRow, b: TaskRow) => (a.oldest?.getTime() ?? Infinity) - (b.oldest?.getTime() ?? Infinity) || 0;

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
                    const { label, description, unit, href } = TASKS[key];
                    const { since, notes = [] } = queues[key]!;
                    return { key, label, description, unit, href, count: since.length, notes, oldest: oldestOf(since) };
                })
                .sort(byOldest),
        }))
        .filter((group) => group.tasks.length > 0);
}

export interface TaskSummary {
    /** Banyaknya baris pekerjaan yang tampil. */
    total: number;
    /** Pekerjaan yang paling lama menunggu, atau null bila tidak ada yang waktunya tercatat. */
    oldest: { label: string; since: Date } | null;
}

/** Kartu ringkasan di atas halaman Task. */
export function summarizeTasks(groups: TaskGroup[]): TaskSummary {
    const rows = groups.flatMap((group) => group.tasks);
    const [first] = [...rows].sort(byOldest);
    return { total: rows.length, oldest: first?.oldest ? { label: first.label, since: first.oldest } : null };
}

/** Angka di menu: banyaknya baris pekerjaan, bukan jumlah barangnya. */
export const countOwnTasks = (role: Role, queues: TaskQueues): number =>
    ownTasks(role).filter((key) => hasWork(queues, key)).length;
