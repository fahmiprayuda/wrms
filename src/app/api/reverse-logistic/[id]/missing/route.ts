import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { RlExecutionService } from '@/services/rl-execution-service';

/** Barang QC ulang tidak ada di rak saat mau diambil (Issue #113). Body: { notes } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const { id } = await params;
    const { rmaNumber } = await RlExecutionService.reportMissingAtPicking(id, await req.json(), user.userId, user.role);
    return NextResponse.json({ message: `${rmaNumber} masuk Investigasi. Barang lain tetap bisa diserahkan.` }, { status: 201 });
  } catch (error) {
    console.error('Error reporting missing re-QC item:', error);
    return errorResponse(error, 'Gagal melaporkan barang.');
  }
}
