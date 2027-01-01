import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { canInspect } from '@/lib/qc-form';
import { REQUEST_RE_QC_ROLE_MESSAGE } from '@/lib/re-qc-request';
import { RlInstructionService } from '@/services/rl-instruction-service';

/** QC meminta barang di rak diturunkan untuk disatukan (Issue #135, #139). Body: { shipmentId, returnItemId, reason } */
export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (user.response) return user.response;
  if (!canInspect(user.role)) return NextResponse.json({ error: REQUEST_RE_QC_ROLE_MESSAGE }, { status: 403 });

  try {
    const { tickets } = await RlInstructionService.requestReQc(await req.json(), user.userId, user.role);
    return NextResponse.json({ message: `Tiket ${tickets.join(', ')} masuk Antrean Tiket SC.`, data: tickets }, { status: 201 });
  } catch (error) {
    console.error('Error requesting re-QC:', error);
    return errorResponse(error, 'Gagal meminta QC Ulang.');
  }
}
