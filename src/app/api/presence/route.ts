import { requireUser } from '@/lib/api-session';
import { PresenceService } from '@/services/presence-service';

/** Tanda user masih membuka aplikasi. */
export async function POST() {
  const session = await requireUser();
  if (session.response) return session.response;
  await PresenceService.touch(session.userId);
  return new Response(null, { status: 204 });
}

/** Dipanggil saat logout. */
export async function DELETE() {
  const session = await requireUser();
  if (session.response) return session.response;
  await PresenceService.leave(session.userId);
  return new Response(null, { status: 204 });
}
