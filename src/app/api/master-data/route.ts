import type { Prisma, TradeType } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const MAX_RANGE_DAYS = 7;

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (session.user.role !== 'SUPER_ADMIN') {
    return NextResponse.json(
      { error: 'Akses ditolak. Master Data hanya dapat diakses oleh Super Admin.' },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const startDate = searchParams.get('startDate');
  const endDate = searchParams.get('endDate');
  const tradeType = searchParams.get('tradeType');
  const search = searchParams.get('search')?.trim();

  if (!startDate || !endDate) {
    return NextResponse.json(
      { error: 'Parameter startDate dan endDate (YYYY-MM-DD) wajib diisi.' },
      { status: 400 }
    );
  }

  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T23:59:59.999`);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return NextResponse.json({ error: 'Format tanggal tidak valid.' }, { status: 400 });
  }

  if (end < start) {
    return NextResponse.json(
      { error: 'Tanggal akhir tidak boleh lebih kecil dari tanggal mulai.' },
      { status: 400 }
    );
  }

  const diffDays = (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays > MAX_RANGE_DAYS) {
    return NextResponse.json(
      { error: 'Rentang tanggal maksimal 7 hari (1 minggu) untuk menjaga performa.' },
      { status: 400 }
    );
  }

  try {
    const where: Prisma.MasterRmaOrderWhereInput = {
      createdAt: {
        gte: start,
        lte: end,
      },
    };

    if (tradeType && tradeType !== 'ALL') {
      where.tradeType = tradeType as TradeType;
    }

    if (search) {
      where.OR = [
        { rmaNumber: { contains: search, mode: 'insensitive' } },
        { trackingNumber: { contains: search, mode: 'insensitive' } },
        { courierName: { contains: search, mode: 'insensitive' } },
        { senderName: { contains: search, mode: 'insensitive' } },
        { items: { some: { sku: { contains: search, mode: 'insensitive' } } } },
        { items: { some: { productName: { contains: search, mode: 'insensitive' } } } },
      ];
    }

    const orders = await prisma.masterRmaOrder.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { rmaNumber: 'asc' }],
      include: {
        items: true,
      },
    });

    // Cross-check status aktual di tabel operasional WRMS (tanpa mengubah Master Data)
    const rmaNumbers = orders.map((o) => o.rmaNumber);
    const operationalOrders =
      rmaNumbers.length > 0
        ? await prisma.returnOrder.findMany({
            where: { rmaNumber: { in: rmaNumbers } },
            select: {
              rmaNumber: true,
              status: true,
              isHandoverComplete: true,
              handoverAt: true,
              needsReQc: true,
              _count: { select: { shipments: { where: { shipmentType: { not: 'RE_QC' } } } } },
            },
          })
        : [];

    const operationalMap = new Map(
      operationalOrders.map((op) => [op.rmaNumber.toUpperCase(), op])
    );

    const enrichedOrders = orders.map((ord) => {
      const matched = operationalMap.get(ord.rmaNumber.toUpperCase());
      return {
        ...ord,
        wrmsStatus: matched
          ? {
              exists: true,
              status: matched.status,
              isHandoverComplete: matched.isHandoverComplete,
              handoverAt: matched.handoverAt,
              needsReQc: matched.needsReQc,
              shipmentCount: matched._count.shipments,
            }
          : { exists: false },
      };
    });

    return NextResponse.json({
      data: enrichedOrders,
      meta: {
        total: enrichedOrders.length,
        startDate,
        endDate,
      },
    });
  } catch (error) {
    console.error('Error fetching master data:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data Master Data RMA.' },
      { status: 500 }
    );
  }
}
