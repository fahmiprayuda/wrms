import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { QcRejectionService } from '@/services/qc-rejection-service';

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const data = await QcRejectionService.completeHandover(await req.json(), { id: user.userId, role: user.role });
    const rejected = data.rejected.length > 0 ? ` ${data.rejected.length} paket ditolak dan masuk "Ditolak QC" di Inbound.` : '';
    return NextResponse.json({ message: `Serah terima ${data.manifestNumber} selesai: ${data.received} paket diterima.${rejected}`, data });
  } catch (error) {
    console.error('Error completing QC handover:', error);
    return errorResponse(error, 'Gagal menutup serah terima.');
  }
}
