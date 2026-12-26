import { errorMessage } from '@/lib/error-message';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { errorResponse, requireUser } from '@/lib/api-session';
import { canInspect, INSPECT_ROLE_MESSAGE } from '@/lib/qc-form';
import { InspectionService } from '@/services/inspection-service';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const rma = searchParams.get('rma');
  const search = searchParams.get('search') ?? undefined;
  const tradeType = searchParams.get('tradeType') ?? undefined;
  const status = searchParams.get('status') ?? undefined;

  try {
    if (rma) {
      const order = await InspectionService.getRmaDetail(rma);
      if (!order) {
        return NextResponse.json({ error: 'RMA tidak ditemukan' }, { status: 404 });
      }
      return NextResponse.json({ data: order });
    }

    const queue = await InspectionService.getInspectionQueue({
      search,
      tradeType,
      status,
    });

    return NextResponse.json({ data: queue });
  } catch (error) {
    console.error('Error in /api/inspection GET:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal mengambil data antrean inspeksi') },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (user.response) return user.response;
  if (!canInspect(user.role)) return NextResponse.json({ error: INSPECT_ROLE_MESSAGE }, { status: 403 });

  try {
    const result = await InspectionService.recordInspection(await req.json(), user.userId);

    return NextResponse.json(
      {
        message: 'Hasil inspeksi QC & grading berhasil disimpan.',
        data: result,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error in /api/inspection POST:', error);
    return errorResponse(error, 'Gagal menyimpan hasil inspeksi QC.');
  }
}
