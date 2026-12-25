import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { QcRejectionService } from '@/services/qc-rejection-service';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const { id } = await params;
    const { message } = await QcRejectionService.performAction(id, await req.json(), { id: user.userId, role: user.role });
    return NextResponse.json({ message });
  } catch (error) {
    console.error('Error resolving QC rejection:', error);
    return errorResponse(error, 'Gagal menyelesaikan kasus.');
  }
}
