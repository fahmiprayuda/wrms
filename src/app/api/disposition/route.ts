import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { DispositionExecutionService } from '@/services/disposition-execution-service';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const search = searchParams.get('search') ?? undefined;
  const tradeType = searchParams.get('tradeType') ?? undefined;
  const status = searchParams.get('status') ?? undefined;

  try {
    const queue = await DispositionExecutionService.getDispositionQueue({
      search,
      tradeType,
      status,
    });

    return NextResponse.json({ data: queue });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengambil antrean disposisi';
    console.error('Error in /api/disposition GET:', error);
    return NextResponse.json({ error: message }, { status: 500 });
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
    const result = await DispositionExecutionService.executeDisposition(body, userId);

    return NextResponse.json(
      {
        message: 'Disposisi berhasil dieksekusi dan barang dipindahkan ke bin tujuan.',
        data: result,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengeksekusi disposisi.';
    console.error('Error in /api/disposition POST:', error);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
