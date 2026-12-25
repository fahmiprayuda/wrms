import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { InvestigationService } from '@/services/investigation-service';

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const data = await InvestigationService.reportMissing(await req.json(), { id: user.userId, role: user.role });
    return NextResponse.json({ message: `${data.rmaNumber} masuk Investigasi. Scan paketnya di halaman ini kalau sudah ketemu.`, data });
  } catch (error) {
    console.error('Error reporting missing package:', error);
    return errorResponse(error, 'Gagal melaporkan paket.');
  }
}
