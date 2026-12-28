import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireAction } from '@/lib/api-session';
import { ScBoxService } from '@/services/sc-box-service';

/** SC membetulkan tanda RMA yang masih satu box (Issue #123). */
export async function POST(req: NextRequest) {
  const user = await requireAction('SC_BOX');
  if (user.response) return user.response;

  try {
    const { rmaNumber, boxmates } = await ScBoxService.change(await req.json(), user.userId);
    return NextResponse.json({
      message: boxmates.length > 0 ? `${rmaNumber} satu box dengan ${boxmates.join(', ')}.` : `${rmaNumber} di box sendiri.`,
    });
  } catch (error) {
    console.error('Error in /api/sc-box POST:', error);
    return errorResponse(error, 'Gagal mengubah tanda box.');
  }
}
