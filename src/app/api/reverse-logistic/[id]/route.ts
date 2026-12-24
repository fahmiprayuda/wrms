import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { RlInstructionService } from '@/services/rl-instruction-service';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const { id } = await params;
    const ticket = await RlInstructionService.performAction(id, await req.json(), user.userId, user.role);
    return NextResponse.json({ message: `Tiket ${ticket.ticketNumber} diperbarui.`, data: ticket });
  } catch (error) {
    console.error('Error updating RL instruction:', error);
    return errorResponse(error, 'Gagal memperbarui tiket.');
  }
}
