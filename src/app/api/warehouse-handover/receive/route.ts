import { errorMessage } from '@/lib/error-message';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';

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
    const result = await WarehouseHandoverService.recordScValidationAndPutaway(body, userId);

    return NextResponse.json({
      message: `Validasi selesai: ${result.matchedCount} RMA cocok & langsung di-putaway, ${result.discrepancyCount} RMA discrepancy (ditahan).`,
      data: result,
    });
  } catch (error) {
    console.error('Error in /api/warehouse-handover/receive POST:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal memvalidasi & memproses putaway manifest Stock Control.') },
      { status: 400 }
    );
  }
}
