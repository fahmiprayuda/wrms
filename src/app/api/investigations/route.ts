import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { investigationActionSchema } from '@/lib/investigation';
import { InvestigationService } from '@/services/investigation-service';

/**
 * GET  /api/investigations : daftar investigasi (aktif + riwayat) beserta timeline serah terima.
 * POST /api/investigations : aksi QC pada investigasi.
 *   { investigationId, action: FOUND_AT_QC | REQUEST_REQC | NOT_FOUND | RECORD_BAC, notes?, bacNumber?, scannedCode? }
 */
export async function GET() {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const data = await InvestigationService.getInvestigations();
        return NextResponse.json({ data });
    } catch (error: unknown) {
        console.error('Error in /api/investigations GET:', error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : 'Gagal memuat investigasi.' },
            { status: 500 }
        );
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
        const parsed = investigationActionSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') },
                { status: 400 }
            );
        }

        const result = await InvestigationService.performAction(parsed.data, userId, session?.user?.role);

        const messages: Record<typeof parsed.data.action, string> = {
            FOUND_AT_QC: result.returnShipmentId
                ? 'Paket ketemu dan kembali ke Pending QC Queue.'
                : 'Investigasi selesai: fisik ditemukan. Barang kembali ke antrean "Siap Diserahkan".',
            REQUEST_REQC: 'Barang dibuka untuk revisi data QC. Lakukan QC ulang di halaman Inspection.',
            NOT_FOUND: 'Fisik ditandai tidak ditemukan. Data digantung sampai nomor BAC dicatat.',
            RECORD_BAC: 'Nomor BAC dicatat. Investigasi ditutup sebagai barang hilang.',
        };

        return NextResponse.json({ message: messages[parsed.data.action], data: result });
    } catch (error: unknown) {
        console.error('Error in /api/investigations POST:', error);
        const status = error instanceof Error && /tidak diizinkan|Hanya Warehouse Lead/.test(error.message) ? 403 : 400;
        return NextResponse.json(
            { error: error instanceof Error ? error.message : 'Gagal memproses investigasi.' },
            { status }
        );
    }
}
