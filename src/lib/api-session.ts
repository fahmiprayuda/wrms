import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { errorMessage, isUnexpectedError } from '@/lib/error-message';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { canPerform, deniedMessage, type OperationalAction } from '@/lib/permissions';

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

/** Seperti `requireUser`, dan menolak peran yang tidak boleh melakukan aksi ini. */
export async function requireAction(action: OperationalAction) {
  const user = await requireUser();
  if (user.response || canPerform(user.role, action)) return user;
  return { response: NextResponse.json({ error: deniedMessage(action) }, { status: 403 }) } as const;
}

/** Balasan error untuk semua route. `status` berlaku untuk aturan bisnis dan validasi; error tak terduga selalu 500. */
export function errorResponse(error: unknown, fallback: string, status = 400) {
  return NextResponse.json(
    { error: errorMessage(error, fallback) },
    { status: isUnexpectedError(error) ? 500 : status }
  );
}
