import { describe, expect, it } from 'vitest';
import { canOpenPage } from '@/lib/permissions';
import {
    buildTaskGroups,
    countOwnTasks,
    finishedWork,
    ownTasks,
    summarizeTasks,
    TASK_KEYS,
    TASKS,
    visibleTasks,
    type TaskQueues,
} from '@/lib/tasks';
import { UserRole } from '@/types/domain';

const { SUPER_ADMIN, WAREHOUSE_LEAD, QC_INSPECTOR, OPERATOR, REVERSE_LOGISTIC } = UserRole;
const at = (day: number) => new Date(Date.UTC(2026, 11, day));
const full: TaskQueues = Object.fromEntries(TASK_KEYS.map((key) => [key, { since: [at(1)] }]));

describe('pembagian Task per peran (Issue #117)', () => {
    it('setiap peran melihat pekerjaannya sendiri, urut mengikuti alur barang', () => {
        expect(visibleTasks(OPERATOR)).toEqual([
            'INBOUND_HANDOVER', 'PRINT_SLIP',
            'SC_CHECKLIST', 'SC_DISCREPANCY', 'PUTAWAY', 'TICKET_NEW', 'TICKET_READY', 'MISSING_ON_RACK',
            'PACKER_RECEIPT', 'PACKING', 'PACKED',
            'OUTBOUND_RECEIPT', 'COURIER_HANDOVER', 'HOLD_RELEASE',
        ]);
        expect(visibleTasks(QC_INSPECTOR)).toEqual([
            'QC_SCAN', 'QC_COMPLETE', 'QC_QUEUE', 'QC_TO_SC', 'QC_TO_PACKER', 'QC_INVESTIGATION',
        ]);
        expect(visibleTasks(REVERSE_LOGISTIC)).toEqual(['RL_WAITING', 'RL_HOLD_MISMATCH']);
    });

    it('Lead dan Super Admin memantau semuanya, tetapi menu hanya menghitung yang perlu diputuskan', () => {
        for (const role of [WAREHOUSE_LEAD, SUPER_ADMIN]) {
            expect(visibleTasks(role)).toEqual(TASK_KEYS);
            expect(ownTasks(role)).toEqual(['REJECTION_DECISION', 'BAC_NUMBER']);
            expect(countOwnTasks(role, full)).toBe(2);
        }
    });

    it('keputusan Lead tidak tampil untuk peran lain', () => {
        for (const role of [OPERATOR, QC_INSPECTOR, REVERSE_LOGISTIC]) {
            expect(visibleTasks(role)).not.toContain('REJECTION_DECISION');
            expect(visibleTasks(role)).not.toContain('BAC_NUMBER');
            expect(ownTasks(role)).toEqual(visibleTasks(role));
        }
    });

    it('tidak ada baris yang membuka halaman tertutup untuk perannya', () => {
        for (const role of Object.values(UserRole)) {
            for (const key of visibleTasks(role)) expect(canOpenPage(role, TASKS[key].href), `${role} ${key}`).toBe(true);
        }
    });

    it('peran kosong atau tidak dikenal tidak mendapat apa pun', () => {
        for (const role of [null, undefined, '', 'ADMIN']) {
            expect(buildTaskGroups(role, full)).toEqual([]);
            expect(countOwnTasks(role, full)).toBe(0);
        }
    });
});

describe('isi halaman Task', () => {
    it('Operator dikelompokkan per area, tanpa nama perannya', () => {
        expect(buildTaskGroups(OPERATOR, full).map((g) => g.title)).toEqual(['Inbound', 'Stock Control', 'Packer', 'Outbound']);
    });

    it('Lead melihat Perlu keputusan paling atas, lalu area dengan nama perannya', () => {
        expect(buildTaskGroups(WAREHOUSE_LEAD, full).map((g) => g.title)).toEqual([
            'Perlu keputusan',
            'Operator · Inbound', 'Operator · Stock Control', 'Operator · Packer', 'Operator · Outbound',
            'QC', 'Reverse Logistic',
        ]);
    });

    it('menyebut jumlah, satuan, rincian, dan yang paling lama menunggu', () => {
        const [group] = buildTaskGroups(REVERSE_LOGISTIC, {
            RL_WAITING: { since: [at(5), null, at(3)], notes: ['1 sedang HOLD'] },
        });
        expect(group.tasks).toEqual([
            {
                key: 'RL_WAITING', label: 'Belum ada instruksi', count: 3, unit: 'barang', notes: ['1 sedang HOLD'], oldest: at(3),
                href: '/reverse-logistic?tab=waiting&qc=GRADED', description: TASKS.RL_WAITING.description,
            },
        ]);
    });

    it('pekerjaan dan area yang kosong tidak ditampilkan dan tidak dihitung', () => {
        const queues: TaskQueues = { PACKING: { since: [at(1), at(2)] }, PACKED: { since: [] }, SC_CHECKLIST: { since: [null] } };
        expect(buildTaskGroups(OPERATOR, queues).map((g) => [g.title, g.tasks.map((t) => t.key)])).toEqual([
            ['Stock Control', ['SC_CHECKLIST']],
            ['Packer', ['PACKING']],
        ]);
        // Yang dihitung barisnya, bukan jumlah barangnya.
        expect(countOwnTasks(OPERATOR, queues)).toBe(2);
        expect(buildTaskGroups(OPERATOR, {})).toEqual([]);
    });
});

describe('urutan dan ringkasan (Issue #127), dan nama di Riwayat (Issue #129)', () => {
    const queues: TaskQueues = {
        SC_CHECKLIST: { since: [null] },
        PUTAWAY: { since: [at(4)] },
        TICKET_NEW: { since: [at(6), at(2)] },
        TICKET_READY: { since: [at(4)] },
        INBOUND_HANDOVER: { since: [at(3)] },
    };

    it('yang paling lama menunggu di atas kelompoknya; yang waktunya tidak tercatat di bawah', () => {
        expect(buildTaskGroups(OPERATOR, queues).map((g) => g.tasks.map((t) => t.key))).toEqual([
            ['INBOUND_HANDOVER'],
            // Putaway dan tiket siap sama lamanya, jadi urutannya tetap mengikuti alur barang.
            ['TICKET_NEW', 'PUTAWAY', 'TICKET_READY', 'SC_CHECKLIST'],
        ]);
    });

    it('ringkasan menghitung baris dan mengambil yang terlama dari semua kelompok', () => {
        expect(summarizeTasks(buildTaskGroups(OPERATOR, queues))).toEqual({
            total: 5,
            oldest: { label: 'Tiket baru', since: at(2) },
        });
        expect(summarizeTasks(buildTaskGroups(OPERATOR, { SC_CHECKLIST: { since: [null] } }))).toEqual({ total: 1, oldest: null });
        expect(summarizeTasks([])).toEqual({ total: 0, oldest: null });
    });

    it('setiap pekerjaan punya penjelasan dan aksi yang menyelesaikannya', () => {
        for (const key of TASK_KEYS) {
            expect(TASKS[key].description, key).not.toBe('');
            expect(Object.keys(TASKS[key].finishedBy), key).not.toEqual([]);
        }
    });

    it('aksi yang dipakai beberapa pekerjaan namanya sama, supaya namanya tidak bergantung urutan', () => {
        const names = new Map<string, string>();
        for (const [action, label] of TASK_KEYS.flatMap((key) => Object.entries(TASKS[key].finishedBy))) {
            expect(names.get(action) ?? label, action).toBe(label);
            names.set(action, label);
        }
    });

    it('Riwayat hanya berisi pekerjaan peran itu; Lead melihat semua peran', () => {
        const qc = finishedWork(QC_INSPECTOR);
        expect(qc.role).toBe(QC_INSPECTOR);
        expect(qc.labels).toMatchObject({ QC_INSPECTION_COMPLETED: 'Hasil QC diisi', HANDOVER_TO_PACKER: 'Barang diserahkan ke Packer' });
        expect(qc.labels).not.toHaveProperty('ITEM_PACKED');
        // Permintaan QC Ulang milik QC, bukan pekerjaan RL (Issue #135).
        expect(qc.labels).toHaveProperty('RE_QC_REQUESTED');
        expect(finishedWork(REVERSE_LOGISTIC)).toEqual({ role: REVERSE_LOGISTIC, labels: { RL_INSTRUCTION_CREATED: 'Instruksi RL dibuat' } });
        for (const role of [WAREHOUSE_LEAD, SUPER_ADMIN]) {
            expect(finishedWork(role).role).toBeNull();
            expect(finishedWork(role).labels).toMatchObject({ ...qc.labels, ITEM_PACKED: 'Barang dikemas' });
        }
        expect(finishedWork('ADMIN').labels).toEqual({});
        expect(finishedWork(null).labels).toEqual({});
    });
});
