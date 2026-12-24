/** Pesan dari error yang tidak diketahui tipenya, atau `fallback` bila kosong. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
