import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { PackerService, processPackerReceiptSchema } from '@/services/packer-service';

export async function GET() {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const data = await PackerService.getPackerStaff();
        return NextResponse.json({ data });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Gagal mengambil daftar petugas Packer';
        console.error('Error in /api/packer/handover GET:', error);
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
        const manifest = await PackerService.createPackerHandover(body, userId);

        return NextResponse.json(
            {
                message: `Manifest ${manifest?.manifestNumber} berhasil dibuat dan diserahkan ke Packer.`,
                data: manifest,
            },
            { status: 201 }
        );
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Gagal membuat serah terima ke Packer.';
        console.error('Error in /api/packer/handover POST:', error);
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
        const parsed = processPackerReceiptSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') },
                { status: 400 }
            );
        }

        const result = await PackerService.processPackerReceipt(parsed.data, userId, {
            allowAnyReceiver: session?.user?.role === 'SUPER_ADMIN',
        });

        const parts: string[] = [];
        if (result.receivedCount > 0) parts.push(`${result.receivedCount} barang diterima`);
        if (result.returnedCount > 0) {
            parts.push(`${result.returnedCount} barang dikembalikan ke QC (fisik tidak diterima)`);
        }
        const status = result.manifestClosed
            ? `Manifest ${result.manifestNumber} selesai diproses.`
            : `Manifest ${result.manifestNumber} masih terbuka, ${result.pendingCount} barang menunggu diproses.`;

        return NextResponse.json({ message: `${parts.join(', ')}. ${status}`, data: result });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Gagal memproses penerimaan Packer.';
        console.error('Error in /api/packer/handover PATCH:', error);
        return NextResponse.json({ error: message }, { status: 400 });
    }
}
