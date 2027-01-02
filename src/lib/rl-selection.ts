/** Memilih barang dari stok gudang untuk satu instruksi RL (Issue #141). Murni, dipakai halaman Pilih Barang dan Preview. */
import { isShippingType, type InstructionInput, type InstructionType } from '@/lib/rl-instruction';
import { withBoxmates, type ScBox } from '@/lib/sc-box';
import { BIN_TYPE_LABELS, isTransitBin } from '@/lib/storage';

/** Filter daftar: seluruh stok, satu jenis storage, atau barang yang berhenti menunggu RL. */
export const ALL_STOCK = 'ALL';
export const URGENT = 'URGENT';
export function parseStockView(value: string): string {
    const isStorage = Object.hasOwn(BIN_TYPE_LABELS, value) && !isTransitBin(value);
    return value === URGENT || isStorage ? value : ALL_STOCK;
}

interface Selectable {
    returnItemId: string;
    rmaNumber: string;
    ineligibleReason: string | null;
    box: ScBox | null;
}
export type Selection<T> = ReadonlyMap<string, T>;

const add = <T extends Selectable>(selected: Selection<T>, rows: T[]): Selection<T> =>
    new Map([...selected, ...rows.filter((r) => !r.ineligibleReason).map((r) => [r.returnItemId, r] as const)]);

/** Keluarkan barang beserta isi box-nya, karena satu box hanya bisa diberi instruksi utuh. */
export function removeItems<T extends Selectable>(selected: Selection<T>, items: T[]): Selection<T> {
    const ids = new Set(items.map((i) => i.returnItemId));
    const boxes = new Set(items.flatMap((i) => i.box?.id ?? []));
    return new Map([...selected].filter(([id, i]) => !ids.has(id) && !(i.box && boxes.has(i.box.id))));
}

/** Centang atau lepas satu barang beserta isi box-nya. `rows` adalah baris yang sedang tampil. */
export const toggleItem = <T extends Selectable>(selected: Selection<T>, item: T, rows: T[]): Selection<T> =>
    selected.has(item.returnItemId) ? removeItems(selected, [item]) : add(selected, withBoxmates([item], rows));

/** Semua baris yang bisa dipilih sudah tercentang. */
export function isAllSelected<T extends Selectable>(selected: Selection<T>, rows: T[]): boolean {
    const eligible = rows.filter((r) => !r.ineligibleReason);
    return eligible.length > 0 && eligible.every((r) => selected.has(r.returnItemId));
}

export const toggleAll = <T extends Selectable>(selected: Selection<T>, rows: T[]): Selection<T> =>
    isAllSelected(selected, rows) ? removeItems(selected, rows) : add(selected, rows);

/** Isian yang berlaku untuk semua barang terpilih. AWB keluar tidak termasuk karena satu per RMA. */
export interface InstructionDetails {
    type: InstructionType;
    destinationName: string;
    scheduledDate: string;
    logisticsPartner: string;
    destinationBinCode: string;
    reason: string;
}

export const emptyDetails: InstructionDetails = {
    type: 'SEND_TO_MERCHANT',
    destinationName: '',
    scheduledDate: '',
    logisticsPartner: '',
    destinationBinCode: '',
    reason: '',
};

/** Satu instruksi per barang. Isian milik jenis instruksi lain tidak ikut terkirim. */
export function buildInstructions(
    items: { returnItemId: string }[],
    details: InstructionDetails,
    awbs: Record<string, string>
): InstructionInput[] {
    const { type, destinationName, scheduledDate, logisticsPartner, destinationBinCode, reason } = details;
    return items.map(({ returnItemId }) => {
        if (isShippingType(type)) {
            return { returnItemId, type, destinationName, scheduledDate, logisticsPartner, outboundAwb: awbs[returnItemId] ?? '' };
        }
        return { returnItemId, type, reason, ...(type === 'RELOCATION' ? { destinationBinCode } : {}) };
    });
}
