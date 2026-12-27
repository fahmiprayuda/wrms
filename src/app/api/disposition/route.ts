import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { errorResponse, requireAction } from '@/lib/api-session';
import { DispositionExecutionService } from '@/services/disposition-execution-service';
import { PutawayService } from '@/services/putaway-service';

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

/** Putaway: simpan barang yang sudah diterima SC ke bin. */
export async function POST(req: NextRequest) {
  const user = await requireAction('PUTAWAY');
  if (user.response) return user.response;

  try {
    const data = await PutawayService.putaway(await req.json(), user.userId);
    const bins = [...new Set(data.map((d) => d.binCode))].join(', ');
    return NextResponse.json({ message: `${data.length} barang disimpan ke ${bins}.`, data }, { status: 201 });
  } catch (error: unknown) {
    console.error('Error in /api/disposition POST:', error);
    return errorResponse(error, 'Gagal menyimpan barang ke bin.');
  }
}
