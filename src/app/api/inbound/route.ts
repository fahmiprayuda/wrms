import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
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
