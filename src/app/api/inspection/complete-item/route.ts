import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { InspectionService } from '@/services/inspection-service';

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const { rmaNumber } = await InspectionService.completeItemData(await req.json(), user.userId, user.role);
    return NextResponse.json({ message: `Data barang RMA ${rmaNumber} tersimpan.` }, { status: 201 });
  } catch (error) {
    console.error('Error completing item data:', error);
    return errorResponse(error, 'Gagal menyimpan data barang.');
  }
}
