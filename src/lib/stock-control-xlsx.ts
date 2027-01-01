import type { Row } from 'write-excel-file/node';
import { boxOrderOf } from '@/lib/sc-box';
import { WIB_OFFSET_MS } from '@/lib/wib';
import type { RecapRow } from '@/services/stock-control-service';

export const RECAP_HEADERS = [
    'No RMA', 'Order ID - Item', 'Nama Produk', 'Qty', 'Storage', 'Tanggal Masuk', 'PIC In', 'Tanggal Keluar', 'PIC Out', 'Keterangan',
];
/** Di layar, tanda box menempel di No RMA. Di Excel kolomnya paling kanan, dan isinya sama untuk semua RMA di box supaya bisa difilter. */
export const RECAP_SHEET_HEADERS = [...RECAP_HEADERS, 'Isi Box', 'RMA Satu Box', 'Asal Paket'];
export const RECAP_COLUMNS = [22, 28, 40, 8, 26, 18, 22, 18, 22, 40, 10, 50, 28].map((width) => ({ width }));

const text = (value: string | null) => ({ type: String, value: value ?? '' });
/** Excel tidak mengenal zona waktu, jadi jamnya digeser supaya tampil sebagai WIB. */
const time = (value: Date | null) =>
    value && { type: Date, value: new Date(value.getTime() + WIB_OFFSET_MS), format: 'dd/mm/yyyy hh:mm' };

export function buildRecapSheet(rows: RecapRow[]): Row[] {
    return [
        RECAP_SHEET_HEADERS.map((value) => ({ value, fontWeight: 'bold' as const })),
        ...rows.map((r): Row => [
            text(r.rmaNumber),
            text(r.orderItemId),
            text(r.productName),
            { type: Number, value: r.quantity },
            text(r.storage),
            time(r.enteredAt),
            text(r.picIn),
            time(r.exitedAt),
            text(r.picOut),
            text(r.note),
            text(r.box && boxOrderOf(r.box, r.rmaNumber)),
            text(r.box && r.box.rmaNumbers.join(', ')),
            text(r.origin),
        ]),
    ];
}
