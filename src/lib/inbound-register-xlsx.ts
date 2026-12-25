import type { Cell, Row } from 'write-excel-file/node';
import { boxLabel } from '@/constants/koli';
import { INBOUND_STATUS_LABELS } from '@/lib/inbound-status';
import { WIB_OFFSET_MS } from '@/lib/wib';
import type { InboundRegisterRow } from '@/services/inbound-register-service';

export const INBOUND_REGISTER_HEADERS = [
    'Tanggal', 'No RMA', 'No AWB', 'Koli', 'Logistik', 'Kurir', 'Penerima', 'Status', 'Waktu HO ke QC', 'Waktu Diterima QC', 'RMA dalam Koli', 'Keterangan',
];
export const INBOUND_REGISTER_COLUMNS = [18, 22, 24, 8, 24, 22, 22, 20, 18, 18, 16, 20].map((width) => ({ width }));

// Excel tidak mengenal zona waktu, jadi jamnya digeser supaya tampil sebagai WIB.
const wibCell = (date: Date | null): Cell =>
    date
        ? { type: Date, value: new Date(date.getTime() + WIB_OFFSET_MS), format: 'dd/mm/yyyy hh:mm' }
        : { type: String, value: '-' };

export function buildInboundRegisterSheet(rows: InboundRegisterRow[]): Row[] {
    return [
        INBOUND_REGISTER_HEADERS.map((value) => ({ value, fontWeight: 'bold' as const })),
        ...rows.map((r): Row => [
            wibCell(r.receivedAt),
            // RMA dan AWB wajib teks: angka panjang tidak boleh berubah jadi 1.23E+15 atau kehilangan nol depan.
            { type: String, value: r.rmaNumber },
            { type: String, value: r.trackingNumber },
            // Bukan angka, supaya tidak ikut terjumlah.
            r.voided ? { type: String, value: '-' } : { type: Number, value: r.koli },
            { type: String, value: r.logistics },
            { type: String, value: r.driverName },
            { type: String, value: r.receiverName },
            { type: String, value: INBOUND_STATUS_LABELS[r.status] },
            wibCell(r.qcHandoverAt),
            wibCell(r.qcReceivedAt),
            // Teks, supaya Excel tidak membacanya sebagai tanggal.
            { type: String, value: boxLabel({ ...r, koliCount: r.koli }) ?? '1/1' },
            { type: String, value: r.note ?? '' },
        ]),
    ];
}
