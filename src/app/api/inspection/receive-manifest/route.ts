import { errorMessage } from '@/lib/error-message';
import { qcReceiveSchema } from '@/lib/qc-receive';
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
  } catch (error) {
    console.error('Error in /api/inspection/receive-manifest GET:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal mengambil daftar manifest serah terima QC.') },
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
    const parsed = qcReceiveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') },
        { status: 400 }
      );
    }

    const result = await InspectionService.receiveQcManifestItems(parsed.data, userId, session?.user?.role);

    return NextResponse.json({
      message:
        parsed.data.method === 'MANUAL'
          ? `${result.receivedCount} paket diterima secara MANUAL (tanpa scan) dan dicatat untuk penelusuran.`
          : `${result.receivedCount} paket berhasil divalidasi (scan) & masuk ke Antrean Meja QC.`,
      data: result,
    });
  } catch (error: unknown) {
    console.error('Error in /api/inspection/receive-manifest POST:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memvalidasi penerimaan barang QC.' },
      { status: 400 }
    );
  }
}
