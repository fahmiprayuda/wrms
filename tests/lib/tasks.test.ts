import { describe, expect, it } from 'vitest';
import { canOpenPage } from '@/lib/permissions';
import { buildTaskGroups, countOwnTasks, ownTasks, TASK_KEYS, TASKS, visibleTasks, type TaskQueues } from '@/lib/tasks';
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
                href: '/reverse-logistic?tab=waiting&qc=GRADED',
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
