import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { InspectionService } from '@/services/inspection-service';

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const manifests = await InspectionService.getIncomingQcManifests();
    return NextResponse.json({ data: manifests });
  } catch (error: any) {
    console.error('Error in /api/inspection/receive-manifest GET:', error);
    return NextResponse.json(
      { error: error?.message || 'Gagal mengambil daftar manifest serah terima QC.' },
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
    const result = await InspectionService.receiveQcManifestItems(
      {
        shipmentIds: Array.isArray(body?.shipmentIds) ? body.shipmentIds : undefined,
        orderIds: Array.isArray(body?.orderIds) ? body.orderIds : undefined,
      },
      userId
    );

    return NextResponse.json({
      message: `${result.receivedCount} paket berhasil divalidasi & masuk ke Antrean Meja QC.`,
      data: result,
    });
  } catch (error: any) {
    console.error('Error in /api/inspection/receive-manifest POST:', error);
    return NextResponse.json(
      { error: error?.message || 'Gagal memvalidasi penerimaan barang QC.' },
      { status: 400 }
    );
  }
}
