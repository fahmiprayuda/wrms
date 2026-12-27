import { errorMessage } from '@/lib/error-message';
import { NextRequest, NextResponse } from 'next/server';
import { requireAction } from '@/lib/api-session';
import { auth } from '@/lib/auth';
import { HandoverService } from '@/services/handover-service';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');

  try {
    if (id) {
      const manifest = await prisma.handoverManifest.findUnique({
        where: { id },
        include: {
          receivedBy: { select: { name: true } },
          returnOrders: true,
        },
      });
      if (!manifest) {
        return NextResponse.json({ error: 'Manifest tidak ditemukan' }, { status: 404 });
      }
      return NextResponse.json({ data: manifest });
    }

    const manifests = await prisma.handoverManifest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: {
        receivedBy: { select: { name: true } },
        returnOrders: true,
      },
    });

    return NextResponse.json({ data: manifests });
  } catch (error) {
    console.error('Error fetching manifests:', error);
    return NextResponse.json({ error: 'Gagal mengambil data manifest serah terima' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const user = await requireAction('COURIER_RECEIPT');
  if (user.response) return user.response;

  try {
    const body = await req.json();
    const manifest = await HandoverService.createManifest(body, user.userId);

    return NextResponse.json(
      {
        message: 'Sesi serah terima berhasil diselesaikan & Bukti Manifest diterbitkan.',
        data: manifest,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error completing handover manifest:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal menyimpan bukti serah terima.') },
      { status: 400 }
    );
  }
}
