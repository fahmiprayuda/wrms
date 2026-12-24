import type { Row } from 'write-excel-file/node';
import { WIB_OFFSET_MS } from '@/lib/wib';
import type { OutboundRegisterRow } from '@/services/outbound-register-service';

export const OUTBOUND_REGISTER_HEADERS = ['Tanggal', 'No RMA', 'No AWB', 'Koli', 'Berat (kg)', 'Logistik', 'Kurir', 'Penyerah'];
export const OUTBOUND_REGISTER_COLUMNS = [18, 22, 24, 16, 12, 24, 22, 22].map((width) => ({ width }));

export function buildOutboundRegisterSheet(rows: OutboundRegisterRow[]): Row[] {
    return [
        OUTBOUND_REGISTER_HEADERS.map((value) => ({ value, fontWeight: 'bold' as const })),
        ...rows.map((r): Row => [
            // Excel tidak mengenal zona waktu, jadi jamnya digeser supaya tampil sebagai WIB.
            { type: Date, value: new Date(r.sentAt.getTime() + WIB_OFFSET_MS), format: 'dd/mm/yyyy hh:mm' },
            { type: String, value: r.rmaNumber },
            { type: String, value: r.awb },
            { type: String, value: r.koliCode },
            r.weightKg === null ? null : { type: Number, value: r.weightKg },
            { type: String, value: r.logistics },
            { type: String, value: r.courierName },
            { type: String, value: r.senderName },
        ]),
    ];
}
