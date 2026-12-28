import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { RlExecutionService } from '@/services/rl-execution-service';

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const data = await RlExecutionService.handoverReQc(await req.json(), user.userId, user.role);
    return NextResponse.json({ message: `${data.count} barang diserahkan ke QC, surat jalan ${data.manifestNumber}.`, data }, { status: 201 });
  } catch (error) {
    console.error('Error creating re-QC handover:', error);
    return errorResponse(error, 'Gagal membuat serah terima QC ulang.');
  }
}
