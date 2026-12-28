import { NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { TaskService } from '@/services/task-service';

/** Angka di menu Task, untuk peran yang sedang login (Issue #117). */
export async function GET() {
  const session = await requireUser();
  if (session.response) return session.response;

  try {
    return NextResponse.json({ data: { count: await TaskService.countForMenu(session.role) } });
  } catch (error) {
    console.error('Error in /api/tasks GET:', error);
    return errorResponse(error, 'Gagal menghitung Task.', 500);
  }
}
