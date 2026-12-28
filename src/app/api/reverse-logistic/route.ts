import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { RlInstructionService } from '@/services/rl-instruction-service';

export async function GET(req: NextRequest) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const data = await RlInstructionService.searchItems(req.nextUrl.searchParams.get('search') ?? '');
    return NextResponse.json({ data });
  } catch (error) {
    console.error('Error searching RL items:', error);
    return errorResponse(error, 'Gagal mencari barang.');
  }
}

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const { tickets, releasedCount } = await RlInstructionService.createInstructions(await req.json(), user.userId, user.role);
    const released = releasedCount > 0 ? ` ${releasedCount} barang yang HOLD di Outbound sekarang Siap Kirim.` : '';
    return NextResponse.json({ message: `${tickets.length} tiket instruksi dibuat.${released}`, data: tickets }, { status: 201 });
  } catch (error) {
    console.error('Error creating RL instructions:', error);
    return errorResponse(error, 'Gagal membuat instruksi.');
  }
}
