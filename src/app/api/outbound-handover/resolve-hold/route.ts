import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { OutboundHandoverService } from '@/services/outbound-handover-service';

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
        if (!body?.returnItemId) {
            return NextResponse.json({ error: 'returnItemId wajib diisi.' }, { status: 400 });
        }

        const result = await OutboundHandoverService.resolveOutboundHold(body.returnItemId, userId);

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
