import { errorMessage } from '@/lib/error-message';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';

const createOptionSchema = z.object({
  optionType: z.enum(['CATEGORY', 'ACTION']),
  code: z
    .string()
    .trim()
    .min(2, 'Kode minimal 2 karakter.')
    .max(40, 'Kode maksimal 40 karakter.')
    .transform((v) => v.toUpperCase().replace(/\s+/g, '_')),
  label: z.string().trim().min(2, 'Label minimal 2 karakter.').max(80),
  description: z.string().trim().max(240).optional().nullable(),
  defaultBinType: z
    .enum([
      'INBOUND_STAGING',
      'QC_AREA',
      'RESTOCK',
      'CLEARANCE',
      'QUARANTINE',
      'SCRAP',
      'MERCHANT_RETURN',
      'OUTBOUND_STAGING',
      'NOT_MATCH',
      'KEEP_LOG',
      'KEEP_WH',
      'KEEP_PO',
    ])
    .optional()
    .nullable(),
  sortOrder: z.number().int().min(0).optional().default(0),
});

const updateOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(240).optional().nullable(),
  defaultBinType: z
    .enum([
      'INBOUND_STAGING',
      'QC_AREA',
      'RESTOCK',
      'CLEARANCE',
      'QUARANTINE',
      'SCRAP',
      'MERCHANT_RETURN',
      'OUTBOUND_STAGING',
      'NOT_MATCH',
      'KEEP_LOG',
      'KEEP_WH',
      'KEEP_PO',
    ])
    .optional()
    .nullable(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const includeInactive =
    searchParams.get('includeInactive') === 'true' &&
    session.user.role === 'SUPER_ADMIN';

  try {
    const options = await prisma.qcConfigOption.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: [{ optionType: 'asc' }, { sortOrder: 'asc' }, { label: 'asc' }],
    });

    return NextResponse.json({ data: options });
  } catch (error) {
    console.error('Error fetching QC options:', error);
    return NextResponse.json({ error: 'Gagal mengambil opsi QC.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.user.role !== 'SUPER_ADMIN') {
    return NextResponse.json(
      { error: 'Akses ditolak. Hanya Super Admin yang dapat menambah opsi QC.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const parsed = createOptionSchema.parse(body);

    const existing = await prisma.qcConfigOption.findUnique({
      where: {
        optionType_code: {
          optionType: parsed.optionType,
          code: parsed.code,
        },
      },
    });
    if (existing) {
      return NextResponse.json(
        { error: `Kode "${parsed.code}" sudah terdaftar pada tipe ${parsed.optionType}.` },
        { status: 409 }
      );
    }

    const created = await prisma.qcConfigOption.create({
      data: {
        optionType: parsed.optionType,
        code: parsed.code,
        label: parsed.label,
        description: parsed.description || null,
        defaultBinType: parsed.defaultBinType || null,
        sortOrder: parsed.sortOrder ?? 0,
      },
    });

    return NextResponse.json({ data: created }, { status: 201 });
  } catch (error) {
    console.error('Error creating QC option:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal menambah opsi QC.') },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.user.role !== 'SUPER_ADMIN') {
    return NextResponse.json(
      { error: 'Akses ditolak. Hanya Super Admin yang dapat mengubah opsi QC.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const parsed = updateOptionSchema.parse(body);

    const updated = await prisma.qcConfigOption.update({
      where: { id: parsed.id },
      data: {
        ...(parsed.label !== undefined ? { label: parsed.label } : {}),
        ...(parsed.description !== undefined ? { description: parsed.description } : {}),
        ...(parsed.defaultBinType !== undefined ? { defaultBinType: parsed.defaultBinType } : {}),
        ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
        ...(parsed.sortOrder !== undefined ? { sortOrder: parsed.sortOrder } : {}),
      },
    });

    return NextResponse.json({ data: updated });
  } catch (error) {
    console.error('Error updating QC option:', error);
    return NextResponse.json(
      { error: errorMessage(error, 'Gagal memperbarui opsi QC.') },
      { status: 400 }
    );
  }
}
