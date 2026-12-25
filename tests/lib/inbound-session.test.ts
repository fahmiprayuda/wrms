import { describe, it, expect } from 'vitest';
import { findScannedPackage } from '@/lib/inbound-session';

const items = [
    { rmaNumber: 'RMA001', trackingNumber: 'JNE111' },
    { rmaNumber: 'RMA002', trackingNumber: 'JNE222' },
];

describe('findScannedPackage', () => {
    it('mengenali RMA maupun AWB tanpa membedakan huruf besar dan spasi', () => {
        expect(findScannedPackage(items, ' rma002 ')).toBe(items[1]);
        expect(findScannedPackage(items, 'jne111')).toBe(items[0]);
    });

    it('mengenali RMA yang sama walaupun AWB-nya berbeda', () => {
        expect(findScannedPackage(items, 'RMA001', 'JNE999')).toBe(items[0]);
    });

    it('mengabaikan kode baru, sebagian kode, dan kode kosong', () => {
        expect(findScannedPackage(items, 'RMA003')).toBeNull();
        expect(findScannedPackage(items, 'RMA00')).toBeNull();
        expect(findScannedPackage([{ rmaNumber: 'RMA001', trackingNumber: '' }], '', undefined, null)).toBeNull();
    });
});
