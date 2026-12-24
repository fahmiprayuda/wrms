import { errorMessage } from '@/lib/error-message';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const [readyOrders, manifests, staff] = await Promise.all([
      WarehouseHandoverService.getReadyForScHandover(),
      WarehouseHandoverService.getWarehouseManifests(),
      WarehouseHandoverService.getWarehouseStaff(),
    ]);

    return NextResponse.json({
      data: { readyOrders, manifests, staff },
    });
  } catch (error) {
    console.error('Error in /api/warehouse-handover GET:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal mengambil data serah terima QC ke Stock Control.') },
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
    const manifest = await WarehouseHandoverService.createScHandoverManifest(body, userId);

    return NextResponse.json(
      {
        message: `Manifest ${manifest?.manifestNumber} berhasil dibuat & diserahkan ke Stock Control.`,
        data: manifest,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error in /api/warehouse-handover POST:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal membuat manifest serah terima QC ke Stock Control.') },
      { status: 400 }
    );
  }
}
