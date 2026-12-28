/** Qty adalah satuan yang dijual (box, set). Pcs adalah jumlah barang di dalamnya, hanya dicatat bila QC mengisinya (Issue #115). */
export interface ItemPcs {
  /** Isi per qty seharusnya. */
  pcsPerQty: number | null;
  /** Total pcs yang datang untuk seluruh qty. */
  physicalPcs: number | null;
}
export type QtyWithPcs = ItemPcs & { quantity: number };

/** Kolom qty dan isi untuk query barang. */
export const qtySelect = { quantity: true, pcsPerQty: true, physicalPcs: true } as const;

/** Jumlah unit fisik, bukan jumlah baris barang. */
export function totalUnits(items: { quantity: number }[]): number {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

/** Total pcs yang datang dari barang yang isinya dicatat, atau null bila tidak ada. */
export function totalPcs(items: { physicalPcs: number | null }[]): number | null {
  const recorded = items.flatMap((i) => i.physicalPcs ?? []);
  return recorded.length > 0 ? recorded.reduce((sum, n) => sum + n, 0) : null;
}

/** Pcs yang datang dikurangi yang seharusnya. 0 bila isinya tidak dicatat. */
export function pcsGap(item: QtyWithPcs): number {
  return item.pcsPerQty === null || item.physicalPcs === null ? 0 : item.physicalPcs - item.quantity * item.pcsPerQty;
}

/** "6/12 pcs", atau null bila isinya tidak dicatat. */
export function pcsText(item: QtyWithPcs): string | null {
  return item.pcsPerQty === null || item.physicalPcs === null ? null : `${item.physicalPcs}/${item.quantity * item.pcsPerQty} pcs`;
}

/** "1 qty (6/12 pcs)", atau "1 qty" bila isinya tidak dicatat. */
export function qtyText(item: QtyWithPcs): string {
  const pcs = pcsText(item);
  return pcs ? `${item.quantity} qty (${pcs})` : `${item.quantity} qty`;
}
