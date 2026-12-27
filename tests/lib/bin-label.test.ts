import { describe, expect, it } from 'vitest';
import { encodeCode128B } from '@/lib/barcode';
import { binLabelsHtml } from '@/lib/bin-label';

describe('binLabelsHtml (Issue #101)', () => {
    it('membuat satu label per bin dan meng-escape nama label', () => {
        const html = binLabelsHtml([
            { code: 'KPO-01-01-01', label: 'Keep PO <b>Rack</b>' },
            { code: 'NOM-01-01-01', label: 'Notmatch' },
        ]);
        expect(html.match(/class="label"/g)).toHaveLength(2);
        expect(html).toContain('aria-label="Barcode KPO-01-01-01"');
        expect(html).toContain('Keep PO &lt;b&gt;Rack&lt;/b&gt;');
    });

    it('barcode dimulai dengan Start B dan diakhiri Stop Code 128', () => {
        const bits = encodeCode128B('KPO-01-01-01');
        expect(bits.startsWith('11010010000')).toBe(true);
        expect(bits.endsWith('1100011101011')).toBe(true);
        expect(bits).toHaveLength(11 * 14 + 13);
    });
});
