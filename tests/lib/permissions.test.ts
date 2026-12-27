import { describe, expect, it } from 'vitest';
import { canPerform, canReceiveInWarehouse, deniedMessage, type OperationalAction } from '@/lib/permissions';
import { UserRole } from '@/types/domain';

const { SUPER_ADMIN, WAREHOUSE_LEAD, QC_INSPECTOR, OPERATOR } = UserRole;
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
