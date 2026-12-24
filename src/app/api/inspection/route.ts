import { errorMessage } from '@/lib/error-message';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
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
    const result = await InspectionService.recordInspection(body, userId);

    return NextResponse.json(
      {
        message: 'Hasil inspeksi QC & grading berhasil disimpan.',
        data: result,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error in /api/inspection POST:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal menyimpan hasil inspeksi QC.') },
      { status: 400 }
    );
  }
}
