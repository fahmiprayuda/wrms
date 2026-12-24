import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { RlExecutionService } from '@/services/rl-execution-service';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const { id } = await params;
    const ticketNumber = await RlExecutionService.execute(id, await req.json(), user.userId, user.role);
    return NextResponse.json({ message: `Tiket ${ticketNumber} dieksekusi.` });
  } catch (error) {
    console.error('Error executing RL instruction:', error);
    return errorResponse(error, 'Gagal mengeksekusi tiket.');
  }
}
