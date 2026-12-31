import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canOpenPage, canPerform, canReceiveInWarehouse, deniedMessage, PAGE_PATHS, pageDeniedMessage, type OperationalAction } from '@/lib/permissions';
import { UserRole } from '@/types/domain';

const { SUPER_ADMIN, WAREHOUSE_LEAD, QC_INSPECTOR, OPERATOR, REVERSE_LOGISTIC } = UserRole;
const ROLES = Object.values(UserRole);

describe('peran aksi operasional (Issue #105)', () => {
    const operator: OperationalAction[] = ['COURIER_RECEIPT', 'HANDOVER_TO_QC', 'SC_CHECKLIST', 'PUTAWAY', 'PACKER', 'OUTBOUND'];
    const qc: OperationalAction[] = ['QC_PHOTO', 'HANDOVER_TO_SC', 'HANDOVER_TO_PACKER'];

    it.each([
        ...operator.map((action) => [action, OPERATOR] as const),
        ...qc.map((action) => [action, QC_INSPECTOR] as const),
    ])('%s hanya untuk %s, Lead, dan Super Admin', (action, main) => {
        const allowed = ROLES.filter((role) => canPerform(role, action));
        expect(allowed.sort()).toEqual([main, WAREHOUSE_LEAD, SUPER_ADMIN].sort());
        expect(deniedMessage(action)).toContain(main === OPERATOR ? 'Hanya Operator atau Warehouse Lead' : 'Hanya QC atau Warehouse Lead');
    });

    it('menolak peran kosong atau tidak dikenal', () => {
        for (const role of [null, undefined, '', 'ADMIN']) {
            expect(canPerform(role, 'PUTAWAY')).toBe(false);
            expect(canReceiveInWarehouse(role)).toBe(false);
        }
    });

    it('penerima di gudang hanya Operator dan Warehouse Lead', () => {
        expect(ROLES.filter(canReceiveInWarehouse).sort()).toEqual([OPERATOR, WAREHOUSE_LEAD].sort());
    });
});

describe('akses halaman per peran (Issue #111)', () => {
    const shared = ['/dashboard', '/tasks', '/daily-report', '/storage', '/inventory', '/rma'];
    const adminOnly = ['/master-data', '/qc-settings', '/storage-config'];
    const opened = (role: string) => PAGE_PATHS.filter((path) => canOpenPage(role, path)).sort();

    it.each([
        [OPERATOR, ['/inbound', '/inbound-register', '/qc-handover', '/putaway', '/packer', '/outbound', '/outbound-register', '/sc-tickets', '/outbound-holds', '/manifests']],
        [QC_INSPECTOR, ['/inspection', '/qc-results', '/qc-handover', '/manifests']],
        [REVERSE_LOGISTIC, ['/reverse-logistic', '/inbound-register', '/outbound-register', '/qc-results', '/outbound-holds']],
    ])('%s hanya membuka halaman yang dipakainya', (role, pages) => {
        expect(opened(role)).toEqual([...shared, ...pages].sort());
    });

    it('Super Admin membuka semuanya, Warehouse Lead semua kecuali halaman admin', () => {
        expect(opened(SUPER_ADMIN)).toEqual([...PAGE_PATHS].sort());
        expect(opened(WAREHOUSE_LEAD)).toEqual(PAGE_PATHS.filter((p) => !adminOnly.includes(p)).sort());
    });

    it('halaman turunan dan query mengikuti induknya, awalan yang mirip tidak', () => {
        expect(canOpenPage(QC_INSPECTOR, '/inspection/RMA1?newForm=1')).toBe(true);
        expect(canOpenPage(OPERATOR, '/inspection/RMA1')).toBe(false);
        expect(canOpenPage(REVERSE_LOGISTIC, '/inbound-register?pending=1')).toBe(true);
        expect(canOpenPage(REVERSE_LOGISTIC, '/inbound?tab=x')).toBe(false);
    });

    it('menolak halaman yang tidak terdaftar dan peran kosong', () => {
        for (const href of ['/halaman-baru', '/constructor', '/', '']) expect(canOpenPage(SUPER_ADMIN, href)).toBe(false);
        for (const role of [null, undefined, '', 'ADMIN']) expect(canOpenPage(role, '/dashboard')).toBe(false);
    });

    it('menyebut siapa yang bisa membuka halamannya', () => {
        expect(pageDeniedMessage('/inbound')).toBe('Hanya Operator atau Warehouse Lead yang bisa membuka halaman Inbound & RMA Scan.');
        expect(pageDeniedMessage('/qc-handover')).toContain('Hanya Operator, QC atau Warehouse Lead');
        expect(pageDeniedMessage('/master-data')).toContain('Hanya Super Admin');
    });

    it('setiap halaman dashboard dibungkus withPageAccess dengan alamatnya sendiri', () => {
        const root = join(process.cwd(), 'src/app/(dashboard)');
        const pages = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /(^|\/)page\.tsx$/.test(f));
        const unguarded = pages.filter(
            (f) => !readFileSync(join(root, f), 'utf8').includes(`export default withPageAccess('/${f.split('/')[0]}',`)
        );
        expect(unguarded).toEqual([]);
        expect([...new Set(pages.map((f) => `/${f.split('/')[0]}`))].sort()).toEqual([...PAGE_PATHS].sort());
    });
});
