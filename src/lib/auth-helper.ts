import type { UserRole } from '@prisma/client';
import type { Session } from 'next-auth';
import { prisma } from '@/lib/prisma';

/**
 * User aktif di database menurut ID, atau email bila ID-nya sudah tidak ada
 * (DB di-reseed sehingga cuid() berubah, tetapi cookie browser masih menyimpan ID lama).
 */
export async function findActiveUser({ id, email }: {
  id?: string | null;
  email?: string | null;
}): Promise<{ id: string; role: UserRole } | null> {
  const select = { id: true, role: true, isActive: true } as const;
  const byId = id ? await prisma.user.findUnique({ where: { id }, select }) : null;
  if (byId?.isActive) return { id: byId.id, role: byId.role };

  const byEmail = email ? await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, select }) : null;
  return byEmail?.isActive ? { id: byEmail.id, role: byEmail.role } : null;
}

export async function resolveAuthenticatedUserId(session: Session | null | undefined): Promise<string | null> {
  return session?.user ? ((await findActiveUser(session.user))?.id ?? null) : null;
}
