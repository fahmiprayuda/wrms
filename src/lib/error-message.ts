/**
 * Pesan yang memang ditulis untuk user: validasi Zod atau `throw new Error('...')` dari aplikasi (Issue #107).
 * Error lain (Prisma, TypeError, library, sistem file) bisa memuat detail internal, jadi hasilnya null.
 */
function readableMessage(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  if ('issues' in error && Array.isArray(error.issues)) return error.issues[0]?.message || null;
  // Turunan Error punya nama sendiri, dan error dari Node atau library membawa `code`.
  if (!(error instanceof Error) || error.name !== 'Error' || 'code' in error) return null;
  return error.message || null;
}

/** Pesan error yang aman ditampilkan ke user, atau `fallback` bila pesannya bukan untuk user. */
export function errorMessage(error: unknown, fallback: string): string {
  return readableMessage(error) ?? fallback;
}

/** Bukan pelanggaran aturan bisnis atau validasi. Error yang dibungkus ulang dinilai dari `cause`-nya. */
export function isUnexpectedError(error: unknown): boolean {
  if (error instanceof Error && error.cause !== undefined) return isUnexpectedError(error.cause);
  return readableMessage(error) === null;
}
