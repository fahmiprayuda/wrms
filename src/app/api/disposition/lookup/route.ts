import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { PutawayService } from '@/services/putaway-service';

/** Alasan No RMA / AWB yang di-scan tidak ada di antrean putaway. */
export async function GET(req: NextRequest) {
  const user = await requireUser();
  if (user.response) return user.response;

  try {
    return NextResponse.json(await PutawayService.explainScan(req.nextUrl.searchParams.get('code') ?? ''));
  } catch (error: unknown) {
    console.error('Error in /api/disposition/lookup GET:', error);
    return errorResponse(error, 'Gagal memeriksa kode.');
  }
}
