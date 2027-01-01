/** Barang mana yang kembali, bila RMA punya lebih dari satu barang yang sudah keluar (Issue #139). Murni, aman di client. */

interface ReleasedItem {
    id: string;
    arrivalId: string | null;
    previousItemId: string | null;
    outboundReleasedAt?: Date | null;
    instructions?: { type: string }[];
}

/** Tiket terakhir yang mengeluarkan barangnya, per jenis kedatangan ulang. Selain ini berarti gagal kirim. */
const TICKET_OF_COMEBACK: Record<string, string> = {
    RETURN_FROM_SC: 'SEND_TO_SERVICE_CENTER',
    EXCHANGE_REPLACEMENT: 'EXCHANGE_SUPPLIER',
};

/** Barang yang sudah keluar dan belum kembali, yang terakhir keluar lebih dulu. */
export function releasedItems<T extends ReleasedItem>(items: T[]): T[] {
    const replaced = new Set(items.map((i) => i.previousItemId));
    return items
        .filter((i) => i.outboundReleasedAt && !replaced.has(i.id))
        .sort((a, b) => b.outboundReleasedAt!.getTime() - a.outboundReleasedAt!.getTime());
}

/**
 * Barang yang dibawa kedatangan ulang ini: yang tujuan kirimnya cocok, lalu yang terakhir keluar. Barang satu kedatangan
 * (data lama berisi beberapa SKU) kembali bersama.
 */
export function comebackItems<T extends ReleasedItem>(items: T[], shipmentType: string): T[] {
    const gone = releasedItems(items);
    const lastTicket = (i: T) => i.instructions?.at(-1)?.type;
    const expected = TICKET_OF_COMEBACK[shipmentType];
    const matches = (i: T) => (expected ? lastTicket(i) === expected : !Object.values(TICKET_OF_COMEBACK).includes(lastTicket(i) ?? ''));
    const back = gone.find(matches) ?? gone[0];
    return back ? gone.filter((i) => i.arrivalId === back.arrivalId) : [];
}
