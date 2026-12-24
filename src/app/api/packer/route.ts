import { NextRequest, NextResponse } from 'next/server';
import { errorResponse } from '@/lib/api-session';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { PackerService } from '@/services/packer-service';

export async function GET(req: NextRequest) {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const queue = searchParams.get('queue');

    try {
        switch (queue) {
            case 'pending-handover': {
                const data = await PackerService.getPendingPackingQueue();
                return NextResponse.json({ data });
            }
            case 'qc-manifests': {
                const data = await PackerService.getPackerManifestsForQc();
                return NextResponse.json({ data });
            }
            case 'incoming-manifests': {
                const data = await PackerService.getIncomingPackerManifests();
                return NextResponse.json({ data });
            }
            case 'ready-to-pack': {
                const data = await PackerService.getReadyToPackQueue();
                return NextResponse.json({ data });
            }
            case 'packed': {
                const data = await PackerService.getPackedQueue();
                return NextResponse.json({ data });
            }
            default:
                return NextResponse.json(
                    { error: 'Parameter queue wajib diisi (pending-handover | qc-manifests | incoming-manifests | ready-to-pack | packed).' },
                    { status: 400 }
                );
        }
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Gagal mengambil antrean packer';
        console.error('Error in /api/packer GET:', error);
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

        if (body.action === 'weigh-koli') {
            const data = await PackerService.weighKoli(body, userId);
            return NextResponse.json({ message: `Berat koli ${data.packageCode} disimpan.`, data });
        }

        if (body.action !== 'record-packing') {
            return NextResponse.json(
                { error: 'Action tidak dikenali. Gunakan { action: "record-packing", ... }.' },
                { status: 400 }
            );
        }

        const result = await PackerService.recordPacking(body, userId);

        return NextResponse.json(
            {
                message: `Packing berhasil dicatat dengan kode paket ${result.packageCode}.`,
                data: result,
            },
            { status: 201 }
        );
    } catch (error: unknown) {
        console.error('Error in /api/packer POST:', error);
        return errorResponse(error, 'Gagal mencatat packing.');
    }
}
