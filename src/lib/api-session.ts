import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';

/** Ambil user id dan role untuk route handler; `response` terisi bila sesi tidak valid. */
export async function requireUser() {
  const session = await auth();
  const userId = await resolveAuthenticatedUserId(session);
  if (!userId) {
    return {
      response: NextResponse.json(
        { error: 'Sesi login tidak valid atau kedaluwarsa. Silakan logout dan login ulang.' },
        { status: 401 }
      ),
    } as const;
  }
  return { userId, role: session?.user?.role } as const;
}

export function errorResponse(error: unknown, fallback: string) {
  const message =
    error && typeof error === 'object' && 'issues' in error
      ? (error as { issues: { message: string }[] }).issues[0].message
      : error instanceof Error
        ? error.message
        : fallback;
  return NextResponse.json({ error: message }, { status: 400 });
}
