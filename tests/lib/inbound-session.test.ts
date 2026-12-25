import { describe, it, expect } from 'vitest';
import { findScannedPackage } from '@/lib/inbound-session';

const items = [
    { rmaNumber: 'RMA001', trackingNumber: 'JNE111' },
    { rmaNumber: 'RMA002', trackingNumber: 'JNE222' },
];

describe('findScannedPackage', () => {
    it('mengenali RMA tanpa membedakan huruf besar dan spasi', () => {
        expect(findScannedPackage(items, ' rma002 ')).toBe(items[1]);
    });

    it('tidak menganggap AWB yang sama sebagai scan ganda', () => {
        expect(findScannedPackage(items, 'JNE111')).toBeNull();
        expect(findScannedPackage(items, 'RMA00')).toBeNull();
    });
});
