import { describe, it, expect } from 'vitest';
import { createOrUpdateScheduleSchema } from '@/services/rl-schedule-service';

describe('RL Schedule Service Module Unit Tests (Issue #22)', () => {
    describe('createOrUpdateScheduleSchema (Zod Validation)', () => {
        const validPayload = {
            returnItemId: 'item-001',
            scheduledDate: '2026-12-10',
            destinationType: 'MERCHANT',
            destinationName: 'Toko Jaya Abadi',
            notes: 'Dijadwalkan sore',
        };

        it('harus lolos validasi untuk payload lengkap', () => {
            const res = createOrUpdateScheduleSchema.safeParse(validPayload);
            expect(res.success).toBe(true);
        });

        it('harus coerce scheduledDate string ISO menjadi Date', () => {
            const res = createOrUpdateScheduleSchema.safeParse(validPayload);
            expect(res.success).toBe(true);
            if (res.success) {
                expect(res.data.scheduledDate instanceof Date).toBe(true);
            }
        });

        it('harus menolak destinationType di luar 4 enum yang ditentukan', () => {
            const res = createOrUpdateScheduleSchema.safeParse({
                ...validPayload,
                destinationType: 'WAREHOUSE',
            });
            expect(res.success).toBe(false);
        });

        it('harus menolak jika destinationName kosong', () => {
            const res = createOrUpdateScheduleSchema.safeParse({ ...validPayload, destinationName: '' });
            expect(res.success).toBe(false);
        });

        it('harus menolak jika returnItemId kosong', () => {
            const res = createOrUpdateScheduleSchema.safeParse({ ...validPayload, returnItemId: '' });
            expect(res.success).toBe(false);
        });

        it('notes bersifat opsional, default ke string kosong', () => {
            const { notes, ...withoutNotes } = validPayload;
            const res = createOrUpdateScheduleSchema.safeParse(withoutNotes);
            expect(res.success).toBe(true);
            if (res.success) {
                expect(res.data.notes).toBe('');
            }
        });

        it('SUPPLIER dan SERVICE_CENTER tetap valid untuk visibilitas RL walau tidak direconciliation', () => {
            expect(
                createOrUpdateScheduleSchema.safeParse({ ...validPayload, destinationType: 'SUPPLIER' }).success
            ).toBe(true);
            expect(
                createOrUpdateScheduleSchema.safeParse({ ...validPayload, destinationType: 'SERVICE_CENTER' }).success
            ).toBe(true);
        });
    });
});

describe('Outbound Reconciliation Decision Logic (ADR-010/011/012)', () => {
    /**
     * Replikasi pure-logic dari checkReconciliation di outbound-handover-service.ts,
     * untuk memverifikasi aturan keputusan tanpa perlu koneksi database nyata.
     */
    function decide(
        schedule: { destinationType: string } | null,
        expectedDestType: 'MERCHANT' | 'CUSTOMER'
    ): 'HOLD_UNSCHEDULED' | 'HOLD_MISMATCH' | 'MATCHED' {
        if (!schedule) return 'HOLD_UNSCHEDULED';
        if (schedule.destinationType !== expectedDestType) return 'HOLD_MISMATCH';
        return 'MATCHED';
    }

    it('item tanpa jadwal RL sama sekali harus HOLD_UNSCHEDULED', () => {
        expect(decide(null, 'MERCHANT')).toBe('HOLD_UNSCHEDULED');
    });

    it('item dengan jadwal tapi destinationType tidak cocok disposisi harus HOLD_MISMATCH', () => {
        expect(decide({ destinationType: 'CUSTOMER' }, 'MERCHANT')).toBe('HOLD_MISMATCH');
    });

    it('item dengan jadwal yang cocok harus MATCHED', () => {
        expect(decide({ destinationType: 'MERCHANT' }, 'MERCHANT')).toBe('MATCHED');
        expect(decide({ destinationType: 'CUSTOMER' }, 'CUSTOMER')).toBe('MATCHED');
    });

    it('RETURN_TO_CUSTOMER disposition harus expect destinationType CUSTOMER', () => {
        const actionType = 'RETURN_TO_CUSTOMER';
        const expectedDestType = actionType === 'RETURN_TO_CUSTOMER' ? 'CUSTOMER' : 'MERCHANT';
        expect(decide({ destinationType: 'CUSTOMER' }, expectedDestType)).toBe('MATCHED');
        expect(decide({ destinationType: 'MERCHANT' }, expectedDestType)).toBe('HOLD_MISMATCH');
    });

    it('RETURN_TO_MERCHANT disposition harus expect destinationType MERCHANT', () => {
        const actionType: string = 'RETURN_TO_MERCHANT';
        const expectedDestType = actionType === 'RETURN_TO_CUSTOMER' ? 'CUSTOMER' : 'MERCHANT';
        expect(expectedDestType).toBe('MERCHANT');
    });
});
