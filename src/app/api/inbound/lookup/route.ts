import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { HandoverService } from '@/services/handover-service';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const code = searchParams.get('code');

  if (!code) {
    return NextResponse.json({ error: 'Parameter code (RMA/AWB) wajib diisi' }, { status: 400 });
  }

  try {
    const order = await HandoverService.lookupCode(code);
    return NextResponse.json({ data: order });
  } catch (error: any) {
    console.error('Error looking up RMA/AWB:', error);
    return NextResponse.json({ error: 'Gagal mencari kode' }, { status: 500 });
  }
}
