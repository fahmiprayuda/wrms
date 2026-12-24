import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { RlExecutionService } from '@/services/rl-execution-service';

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if ('response' in user) return user.response;

  try {
    const manifest = await RlExecutionService.handToPacker(await req.json(), user.userId, user.role);
    return NextResponse.json({ message: `Manifest ${manifest.manifestNumber} dibuat untuk Packer.`, data: manifest }, { status: 201 });
  } catch (error) {
    console.error('Error handing RL items to packer:', error);
    return errorResponse(error, 'Gagal menyerahkan ke Packer.');
  }
}
