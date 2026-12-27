/** Label barcode rak, dicetak dari Storage Config untuk mengganti label yang rusak (Issue #101). */
import { generateBarcodeSvgString } from '@/lib/barcode';

interface LabelBin {
    code: string;
    label: string;
}

const escapeHtml = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Ukuran label 90 x 42 mm: muat dua kolom di A4, dan satu per lembar di printer label 100 x 50 mm. */
export function binLabelsHtml(bins: LabelBin[]): string {
    const labels = bins
        .map(
            (bin) => `
      <div class="label">
        ${generateBarcodeSvgString(bin.code, { height: 84, barWidth: 2 })}
        <div class="code">${escapeHtml(bin.code)}</div>
        <div class="name">${escapeHtml(bin.label)}</div>
      </div>`
        )
        .join('');

    return `<!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="utf-8" />
      <title>Label Bin (${bins.length})</title>
      <style>
        @page { margin: 4mm; }
        body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
        .sheet { display: flex; flex-wrap: wrap; gap: 4mm; }
        .label { box-sizing: border-box; width: 90mm; height: 42mm; padding: 3mm 5mm; border: 1px dashed #94a3b8; text-align: center; overflow: hidden; break-inside: avoid; }
        .label svg { display: block; width: 100%; height: 20mm; }
        .code { margin-top: 1.5mm; font-family: 'Courier New', monospace; font-size: 18pt; font-weight: bold; line-height: 1.1; }
        .name { font-size: 9pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      </style>
    </head>
    <body>
      <div class="sheet">${labels}
      </div>
      <script>window.onload = function () { window.print(); };</script>
    </body>
    </html>`;
}

/** Return false bila browser memblokir jendela cetak. */
export function printBinLabels(bins: LabelBin[]): boolean {
    const win = window.open('', '_blank', 'width=820,height=700');
    if (!win) return false;
    win.document.write(binLabelsHtml(bins));
    win.document.close();
    return true;
}
