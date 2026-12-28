import { describe, it, expect } from 'vitest';
import {
    canCompleteHandover,
    canReceiveForQc,
    canResolveRejection,
    isAwaitingDecision,
    rejectionActionSchema,
    rejectionAlertKind,
    type RejectionState,
} from '@/lib/qc-rejection';
import { getItemPosition } from '@/lib/item-position';
import { RmaStateMachine } from '@/services/rma-service';

const at = (day: number) => new Date(`2026-12-${day}T03:00:00Z`);

describe('hak serah terima QC', () => {
    const manifest = { receivedByQcId: 'dewi' };
    it('hanya penerima yang dipilih atau Lead yang bisa Selesai Terima', () => {
        expect(canCompleteHandover(manifest, { id: 'dewi', role: 'QC_INSPECTOR' })).toBe(true);
        expect(canCompleteHandover(manifest, { id: 'budi', role: 'QC_INSPECTOR' })).toBe(false);
        expect(canCompleteHandover(manifest, { id: 'hendra', role: 'WAREHOUSE_LEAD' })).toBe(true);
        expect(canCompleteHandover(manifest, { id: 'dewi', role: 'OPERATOR' })).toBe(false);
    });

    it('manifest lama tanpa penerima bisa ditutup petugas QC mana pun', () => {
        expect(canCompleteHandover({ receivedByQcId: null }, { id: 'budi', role: 'QC_INSPECTOR' })).toBe(true);
        expect(canCompleteHandover({ receivedByQcId: null }, { id: 'x', role: 'OPERATOR' })).toBe(false);
    });

    it('semua QC boleh scan, tetapi hanya Lead yang memutuskan kasus', () => {
        expect(canReceiveForQc('QC_INSPECTOR')).toBe(true);
        expect(canReceiveForQc('OPERATOR')).toBe(false);
        expect(canResolveRejection('QC_INSPECTOR')).toBe(false);
        expect(canResolveRejection('OPERATOR')).toBe(false);
        expect(canResolveRejection('WAREHOUSE_LEAD')).toBe(true);
    });
});

describe('rejectionActionSchema', () => {
    const resolve = (data: object) => rejectionActionSchema.safeParse({ action: 'RESOLVE', ...data }).success;
    it('barang hilang wajib nomor BAC, dan "ketemu" tidak bisa dipilih manual', () => {
        expect(resolve({ resolution: 'MISINPUT' })).toBe(true);
        expect(resolve({ resolution: 'LOST' })).toBe(false);
        expect(resolve({ resolution: 'LOST', bacNumber: 'BAC-01' })).toBe(true);
        expect(resolve({ resolution: 'FOUND' })).toBe(false);
    });
});

describe('rejectionAlertKind', () => {
    const base: RejectionState = {
        status: 'SOLVED', resolution: 'MISINPUT', resolvedAt: at(20), shipmentType: 'MAIN',
        arrivedShipmentId: null, reArrivalApprovedAt: null, shipment: null,
    };
    it('salah input memunculkan peringatan sampai RMA-nya benar-benar datang', () => {
        expect(rejectionAlertKind(base, null)).toBe('FIRST_ARRIVAL');
        expect(rejectionAlertKind({ ...base, resolution: 'NOT_ARRIVED' }, at(19))).toBe('FIRST_ARRIVAL');
        expect(rejectionAlertKind(base, at(21))).toBeNull();
    });

    it('kasus terbuka memperingatkan selama paketnya belum datang atau diserahkan lagi', () => {
        const open: RejectionState = { ...base, status: 'OPEN', resolution: null, resolvedAt: null, shipment: { qcHandoverAt: null } };
        expect(rejectionAlertKind(open, at(19))).toBe('INVESTIGATING');
        expect(rejectionAlertKind({ ...open, arrivedShipmentId: 's2' }, at(19))).toBeNull();
        expect(rejectionAlertKind({ ...open, shipment: { qcHandoverAt: at(20) } }, at(19))).toBeNull();
    });

    it('barang hilang menunggu izin Lead, dan barang ketemu tidak perlu peringatan', () => {
        expect(rejectionAlertKind({ ...base, resolution: 'LOST' }, null)).toBe('LOST');
        expect(rejectionAlertKind({ ...base, resolution: 'LOST', reArrivalApprovedAt: at(21) }, null)).toBe('FIRST_ARRIVAL');
        expect(rejectionAlertKind({ ...base, resolution: 'FOUND' }, null)).toBeNull();
    });
});

it('status RMA hanya mundur bila belum dinilai dan tidak ada kedatangan lain di QC', () => {
    const after = RmaStateMachine.statusAfterQcRejection;
    expect(after('UNDER_INSPECTION', { inspected: false, hasOtherArrivalAtQc: false })).toBe('RECEIVED');
    expect(after('UNDER_INSPECTION', { inspected: false, hasOtherArrivalAtQc: true })).toBe('UNDER_INSPECTION');
    expect(after('UNDER_INSPECTION', { inspected: true, hasOtherArrivalAtQc: false })).toBe('UNDER_INSPECTION');
    expect(after('GRADED', { inspected: false, hasOtherArrivalAtQc: false })).toBe('GRADED');
    expect(RmaStateMachine.canTransition('UNDER_INSPECTION', 'RECEIVED')).toBe(false);
});

it('barang yang ditolak QC berposisi Investigasi sampai diserahkan lagi', () => {
    const item = {
        packingStatus: 'NOT_APPLICABLE', reconciliationStatus: 'NOT_APPLICABLE', bin: null, graded: false,
        waitingPutaway: false, investigationStatus: null, reQcAtQc: null, rejectedByQc: true,
    };
    expect(getItemPosition({ ...item, sentToQc: false }).stage).toBe('INVESTIGATION');
    expect(getItemPosition({ ...item, sentToQc: true }).stage).toBe('QC');
});

describe('kasus yang bisa diputuskan Lead (Issue #117)', () => {
    it('masih terbuka dan paketnya belum diserahkan lagi ke QC', () => {
        expect(isAwaitingDecision({ status: 'OPEN', shipment: { qcHandoverAt: null } })).toBe(true);
        expect(isAwaitingDecision({ status: 'OPEN', shipment: null })).toBe(true);
        expect(isAwaitingDecision({ status: 'OPEN', shipment: { qcHandoverAt: at(27) } })).toBe(false);
        expect(isAwaitingDecision({ status: 'SOLVED', shipment: { qcHandoverAt: null } })).toBe(false);
    });
});
