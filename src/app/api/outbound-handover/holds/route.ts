import { NextResponse } from 'next/server';
import { errorResponse } from '@/lib/api-session';
import { auth } from '@/lib/auth';
import { OutboundHandoverService } from '@/services/outbound-handover-service';

export async function GET() {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const data = await OutboundHandoverService.getOutboundHolds();
        return NextResponse.json({ data });
    } catch (error: unknown) {
        console.error('Error in /api/outbound-handover/holds GET:', error);
        return errorResponse(error, 'Gagal mengambil daftar HOLD.', 500);
    }
}
