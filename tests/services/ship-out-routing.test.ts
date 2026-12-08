import { describe, it, expect } from 'vitest';
import {
    resolveShipOutDispositionFromQcAction,
    isShipOutDisposition,
    SHIP_OUT_QC_ACTION_TO_DISPOSITION,
} from '@/constants/rma';

describe('Routing ship-out dari Action hasil QC', () => {
    describe('resolveShipOutDispositionFromQcAction', () => {
        it('RETURN_TO_MP -> RETURN_TO_MERCHANT (jalur QC -> Packer)', () => {
            expect(resolveShipOutDispositionFromQcAction('RETURN_TO_MP')).toBe('RETURN_TO_MERCHANT');
        });

        it('RETURN_TO_CUSTOMER -> RETURN_TO_CUSTOMER (jalur QC -> Packer)', () => {
            expect(resolveShipOutDispositionFromQcAction('RETURN_TO_CUSTOMER')).toBe('RETURN_TO_CUSTOMER');
        });

        it.each(['RETURN_TO_WH', 'SEND_TO_SC', 'CLAIM_LOGISTICS', 'DESTROY'])(
            'Action non-ship-out "%s" -> null (tetap jalur QC -> SC)',
            (code) => {
                expect(resolveShipOutDispositionFromQcAction(code)).toBeNull();
            }
        );

        it('tidak peka huruf besar/kecil dan spasi', () => {
            expect(resolveShipOutDispositionFromQcAction('  return_to_mp ')).toBe('RETURN_TO_MERCHANT');
        });

        it('null/undefined/kosong -> null (default ke jalur SC, bukan ship-out)', () => {
            expect(resolveShipOutDispositionFromQcAction(null)).toBeNull();
            expect(resolveShipOutDispositionFromQcAction(undefined)).toBeNull();
            expect(resolveShipOutDispositionFromQcAction('')).toBeNull();
        });

        it('kode tak dikenal -> null', () => {
            expect(resolveShipOutDispositionFromQcAction('SOMETHING_NEW')).toBeNull();
        });
    });

    describe('konsistensi dengan isShipOutDisposition', () => {
        it('semua hasil pemetaan ship-out dikenali sebagai disposisi ship-out', () => {
            for (const disp of Object.values(SHIP_OUT_QC_ACTION_TO_DISPOSITION)) {
                expect(isShipOutDisposition(disp)).toBe(true);
            }
        });

        it('disposisi jalur SC bukan ship-out', () => {
            for (const t of ['RESTOCK', 'CLEARANCE_SALE', 'QUARANTINE', 'SCRAP']) {
                expect(isShipOutDisposition(t)).toBe(false);
            }
        });
    });
});
