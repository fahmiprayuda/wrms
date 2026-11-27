import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { InboundService, handoverToQcSchema } from '@/services/inbound-service';

export async function POST(req: NextRequest) {
  const session = await auth();
  const userId = await resolveAuthenticatedUserId(session);
  if (!userId) {
    return NextResponse.json(
      { error: 'Sesi login tidak valid atau kedaluwarsa. Silakan logout dan login ulang.' },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const parsed = handoverToQcSchema.parse(body);
    const updated = await InboundService.handoverToQc(parsed.orderIds, userId);

    return NextResponse.json({
      message: `${updated.length} paket berhasil di-handover ke tim QC.`,
      data: updated,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal handover paket ke tim QC.';
    console.error('Error in /api/inbound/handover-qc:', error);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
