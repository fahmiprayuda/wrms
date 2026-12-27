import { NextRequest, NextResponse } from 'next/server';
import { requireAction } from '@/lib/api-session';
import { OutboundHandoverService } from '@/services/outbound-handover-service';

export async function POST(req: NextRequest) {
    const user = await requireAction('OUTBOUND');
    if (user.response) return user.response;

    try {
        const body = await req.json();
        if (!body?.returnItemId) {
            return NextResponse.json({ error: 'returnItemId wajib diisi.' }, { status: 400 });
        }

        const result = await OutboundHandoverService.resolveOutboundHold(body.returnItemId, user.userId);

        return NextResponse.json({
            message: 'Barang sudah sesuai instruksi RL dan siap diserahkan ke kurir.',
            data: result,
        });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Gagal menyelesaikan HOLD.';
        console.error('Error in /api/outbound-handover/resolve-hold POST:', error);
        return NextResponse.json({ error: message }, { status: 400 });
    }
}
