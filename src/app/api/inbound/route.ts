import type { Prisma } from '@prisma/client';
import { errorMessage } from '@/lib/error-message';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { InboundService } from '@/services/inbound-service';
import { prisma } from '@/lib/prisma';
import { RmaStatus } from '@/types/domain';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search') || '';
    const courier = searchParams.get('courier') || '';
    const status = searchParams.get('status') || '';

    const whereClause: Prisma.ReturnOrderWhereInput = {};

    if (search) {
      whereClause.OR = [
        { rmaNumber: { contains: search, mode: 'insensitive' } },
        { trackingNumber: { contains: search, mode: 'insensitive' } },
        { senderName: { contains: search, mode: 'insensitive' } },
        { returnItems: { some: { sku: { contains: search, mode: 'insensitive' } } } },
        { returnItems: { some: { productName: { contains: search, mode: 'insensitive' } } } },
      ];
    }

    if (courier) {
      whereClause.courierName = { contains: courier, mode: 'insensitive' };
    }

    if (status) {
      whereClause.status = status as RmaStatus;
    }

    const orders = await prisma.returnOrder.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        returnItems: {
          include: {
            currentBin: true,
          },
        },
        receivedBy: {
          select: { id: true, name: true, role: true },
        },
      },
    });

    return NextResponse.json({ data: orders });
  } catch (error) {
    console.error('Error fetching inbound orders:', error);
    return NextResponse.json({ error: 'Gagal mengambil data inbound' }, { status: 500 });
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
    const result = await InboundService.createInbound(body, userId);

    return NextResponse.json(
      {
        message: 'Paket retur berhasil diregistrasi ke sistem.',
        data: result,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error creating inbound order:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal menyimpan data inbound.') },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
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
    const { orderId, targetStatus } = body;

    if (!orderId || !targetStatus) {
      return NextResponse.json(
        { error: 'orderId dan targetStatus wajib diisi.' },
        { status: 400 }
      );
    }

    const updated = await InboundService.transitionStatus(
      orderId,
      targetStatus as RmaStatus,
      userId
    );

    return NextResponse.json({
      message: `Status RMA berhasil diubah ke ${targetStatus}.`,
      data: updated,
    });
  } catch (error) {
    console.error('Error transitioning order status:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal memperbarui status order.') },
      { status: 400 }
    );
  }
}
