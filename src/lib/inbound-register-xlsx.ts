import type { Row } from 'write-excel-file/node';
import { WIB_OFFSET_MS } from '@/lib/wib';
import type { InboundRegisterRow } from '@/services/inbound-register-service';

export const INBOUND_REGISTER_HEADERS = ['Tanggal', 'No RMA', 'No AWB', 'Koli', 'Logistik', 'Kurir', 'Penerima'];
export const INBOUND_REGISTER_COLUMNS = [18, 22, 24, 8, 24, 22, 22].map((width) => ({ width }));

export function buildInboundRegisterSheet(rows: InboundRegisterRow[]): Row[] {
    return [
        INBOUND_REGISTER_HEADERS.map((value) => ({ value, fontWeight: 'bold' as const })),
        ...rows.map((r): Row => [
            // Excel tidak mengenal zona waktu, jadi jamnya digeser supaya tampil sebagai WIB.
            { type: Date, value: new Date(r.receivedAt.getTime() + WIB_OFFSET_MS), format: 'dd/mm/yyyy hh:mm' },
            // RMA dan AWB wajib teks: angka panjang tidak boleh berubah jadi 1.23E+15 atau kehilangan nol depan.
            { type: String, value: r.rmaNumber },
            { type: String, value: r.trackingNumber },
            { type: Number, value: r.koli },
            { type: String, value: r.logistics },
            { type: String, value: r.driverName },
            { type: String, value: r.receiverName },
        ]),
    ];
}
