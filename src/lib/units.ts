/** Jumlah unit fisik, bukan jumlah baris barang. */
export function totalUnits(items: { quantity: number }[]): number {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}
