import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireAction } from '@/lib/api-session';
import { CourierHandoverService } from '@/services/courier-handover-service';

export async function POST(req: NextRequest) {
  const user = await requireAction('OUTBOUND');
  if ('response' in user) return user.response;

  try {
    const data = await CourierHandoverService.createHandover(await req.json(), user.userId);
    return NextResponse.json(
      { message: `Manifest ${data.manifestNumber}: ${data.koliCount} koli diserahkan ke kurir.`, data },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error creating courier handover:', error);
    return errorResponse(error, 'Gagal menyerahkan ke kurir.');
  }
}
