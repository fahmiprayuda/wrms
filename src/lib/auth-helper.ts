import type { Session } from 'next-auth';
import { prisma } from '@/lib/prisma';

/**
 * Memastikan user ID dari JWT session masih ada dan aktif di PostgreSQL.
 * Jika DB baru di-reseed sehingga cuid() berubah tetapi cookie JWT browser masih menyimpan ID lama,
 * helper ini otomatis melakukan fallback lookup berdasarkan email user.
 */
export async function resolveAuthenticatedUserId(
  session: Session | null | undefined
): Promise<string | null> {
  if (!session?.user) return null;

  const { id, email } = session.user;

  if (id) {
    const byId = await prisma.user.findUnique({
      where: { id },
      select: { id: true, isActive: true },
    });
    if (byId?.isActive) {
      return byId.id;
    }
  }

  if (email) {
    const byEmail = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
      select: { id: true, isActive: true },
    });
    if (byEmail?.isActive) {
      return byEmail.id;
    }
  }

  return null;
}
