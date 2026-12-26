/** Pesan dari error yang tidak diketahui tipenya, atau `fallback` bila kosong. Error Zod diambil pesan pertamanya. */
export function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'issues' in error && Array.isArray(error.issues)) {
    return error.issues[0]?.message || fallback;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}
