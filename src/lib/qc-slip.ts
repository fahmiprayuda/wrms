/** Slip hasil QC yang tersimpan, dicetak dari QC Result dan form QC. */
import { generateBarcodeSvgString } from '@/lib/barcode';
import { describeChecks, destinationLabel, type StoredChecks } from '@/lib/qc-form';

export interface QcSlip extends StoredChecks {
  grade: string;
  qcCategoryLabel?: string | null;
  qcActionLabel?: string | null;
  physicalCondition: string;
  notes?: string | null;
  inspectedAt: string | Date;
  inspector?: { name: string } | null;
  shipment?: { shipmentType: string; shipmentSeq: number } | null;
  item: { sku: string; productName: string; quantity: number };
  order: { rmaNumber: string; orderItemId?: string | null; notes?: string | null };
}

export function formatInspectedAt(val?: string | Date | null) {
  if (!val) return '—';
  return new Date(val).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  });
}

export function arrivalLabel(shipment?: { shipmentType: string; shipmentSeq: number } | null) {
  if (!shipment) return 'Main';
  if (shipment.shipmentType === 'RETURN_FROM_SC') {
    return `Return from SC #${shipment.shipmentSeq}`;
  }
  if (shipment.shipmentType === 'RETURN_FROM_MP') {
    return `Return from MP #${shipment.shipmentSeq}`;
  }
  if (shipment.shipmentType === 'EXCHANGE_REPLACEMENT') {
    return `Exchange #${shipment.shipmentSeq}`;
  }
  if (shipment.shipmentType === 'SUPPLEMENTARY') {
    return `Follow-up #${shipment.shipmentSeq}`;
  }
  return 'Main';
}

export function printQcResultSlip(record: QcSlip) {
  const { order, item } = record;

  const barcodeSvg = generateBarcodeSvgString(order.rmaNumber, {
    height: 44,
    barWidth: 1.7,
  });

  const escapeHtml = (val: unknown) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const arrival = arrivalLabel(record.shipment);
  const inspectedAtText = formatInspectedAt(record.inspectedAt);

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="utf-8" />
      <title>QC Result - ${escapeHtml(order.rmaNumber)}</title>
      <style>
        body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 20px; font-size: 12px; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
        .title { font-size: 16px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; }
        .subtitle { font-size: 11px; color: #475569; margin-top: 3px; }
        .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; margin-bottom: 12px; }
        .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: bold; margin-bottom: 2px; }
        .val { font-size: 12px; font-weight: 600; color: #0f172a; overflow-wrap: anywhere; }
        .highlight { background: #f8fafc; border: 1.5px solid #0f172a; border-radius: 6px; padding: 10px 12px; margin-bottom: 12px; }
        .row { display: flex; margin-bottom: 4px; }
        .row-k { width: 130px; color: #475569; flex-shrink: 0; }
        .row-v { font-weight: 600; color: #0f172a; }
        .sig-box { margin-top: 20px; display: flex; justify-content: flex-end; }
        .sig { width: 220px; text-align: center; }
        .sig-line { border-top: 1px solid #0f172a; margin-top: 46px; padding-top: 4px; font-weight: bold; }
        @media print { body { margin: 8px; } }
      </style>
    </head>
    <body>
      <div class="header">
        <div>
          <div class="title">Hasil Pemeriksaan QC (QC Result)</div>
          <div class="subtitle">Kedatangan: ${escapeHtml(arrival)} • ${escapeHtml(inspectedAtText)}</div>
        </div>
        <div>${barcodeSvg}</div>
      </div>

      <div class="box">
        <div class="row"><div class="row-k">Nama Produk</div><div class="row-v">: ${escapeHtml(item.productName)}</div></div>
        <div class="row"><div class="row-k">SKU</div><div class="row-v">: ${escapeHtml(item.sku)}</div></div>
        <div class="row"><div class="row-k">Qty</div><div class="row-v">: ${escapeHtml(record.systemQuantity ?? item.quantity)} pcs</div></div>
        <div class="row"><div class="row-k">No. RMA</div><div class="row-v">: ${escapeHtml(order.rmaNumber)}</div></div>
        <div class="row"><div class="row-k">No. Order ID-Item</div><div class="row-v">: ${escapeHtml(order.orderItemId || '—')}</div></div>
        <div class="row"><div class="row-k">Alasan Return</div><div class="row-v">: ${escapeHtml(order.notes || '—')}</div></div>
      </div>

      <div class="highlight">
        <div class="grid2">
          <div>
            <div class="label">Tujuan Barang</div>
            <div class="val" style="font-size: 14px;">${escapeHtml(destinationLabel(record))}</div>
          </div>
          <div>
            <div class="label">Grade</div>
            <div class="val" style="font-size: 14px;">${escapeHtml(record.grade.replace('GRADE_', ''))}</div>
          </div>
        </div>
      </div>

      <div class="box">
        <div class="grid2" style="margin-bottom: 8px;">
          ${describeChecks(record)
            .map((c) => `<div><div class="label">${escapeHtml(c.label)}</div><div class="val">${escapeHtml(c.value)}</div></div>`)
            .join('')}
        </div>
        <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #e2e8f0;">
          <div class="label">Catatan QC</div>
          <div>${escapeHtml(record.physicalCondition || '—')}</div>
        </div>
        ${
          record.notes
            ? `<div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #e2e8f0;">
                <div class="label">Catatan Tambahan QC</div>
                <div>${escapeHtml(record.notes)}</div>
              </div>`
            : ''
        }
      </div>

      <div class="sig-box">
        <div class="sig">
          <div class="label">Diperiksa Oleh (Tim QC)</div>
          <div class="sig-line">${escapeHtml(record.inspector?.name || 'Petugas QC')}</div>
        </div>
      </div>

      <script>
        window.onload = function() { window.print(); };
      </script>
    </body>
    </html>
  `;

  const win = window.open('', '_blank', 'width=820,height=700');
  if (win) {
    win.document.write(htmlContent);
    win.document.close();
  }
}
