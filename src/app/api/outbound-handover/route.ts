import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { OutboundHandoverService } from '@/services/outbound-handover-service';

export async function GET() {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const data = await OutboundHandoverService.getOutboundStaff();
        return NextResponse.json({ data });
    } catch (error: unknown) {
        const message =
            error instanceof Error ? error.message : 'Gagal mengambil daftar petugas Outbound';
        console.error('Error in /api/outbound-handover GET:', error);
        return NextResponse.json({ error: message }, { status: 500 });
    }
}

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
        const manifest = await OutboundHandoverService.createOutboundHandover(body, userId);

        return NextResponse.json(
            {
                message: `Manifest ${manifest?.manifestNumber} berhasil dibuat dan diserahkan ke Outbound.`,
                data: manifest,
            },
            { status: 201 }
        );
    } catch (error: unknown) {
        const message =
            error instanceof Error ? error.message : 'Gagal membuat serah terima ke Outbound.';
        console.error('Error in /api/outbound-handover POST:', error);
        return NextResponse.json({ error: message }, { status: 400 });
    }
}

export async function PATCH(req: NextRequest) {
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
        if (!body.manifestId) {
            return NextResponse.json({ error: 'manifestId wajib diisi.' }, { status: 400 });
        }

        const result = await OutboundHandoverService.confirmOutboundReceipt(body.manifestId, userId);

        return NextResponse.json({
            message: 'Penerimaan barang oleh Outbound berhasil dikonfirmasi.',
            data: result,
        });
    } catch (error: unknown) {
        const message =
            error instanceof Error ? error.message : 'Gagal mengkonfirmasi penerimaan Outbound.';
        console.error('Error in /api/outbound-handover PATCH:', error);
        return NextResponse.json({ error: message }, { status: 400 });
    }
}
