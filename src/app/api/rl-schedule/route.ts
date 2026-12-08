import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { resolveAuthenticatedUserId } from '@/lib/auth-helper';
import { RlScheduleService } from '@/services/rl-schedule-service';

export async function GET(req: NextRequest) {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const { searchParams } = new URL(req.url);
        const search = searchParams.get('search');

        if (search) {
            const data = await RlScheduleService.searchShipOutItems(search);
            return NextResponse.json({ data });
        }

        const dateFromStr = searchParams.get('dateFrom');
        const dateToStr = searchParams.get('dateTo');

        const data = await RlScheduleService.getScheduleBoard(
            dateFromStr ? new Date(dateFromStr) : undefined,
            dateToStr ? new Date(dateToStr) : undefined
        );

        return NextResponse.json({ data });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Gagal mengambil papan jadwal RL.';
        console.error('Error in /api/rl-schedule GET:', error);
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
        const schedule = await RlScheduleService.createOrUpdateSchedule(body, userId);

        return NextResponse.json(
            { message: 'Jadwal pengeluaran barang berhasil disimpan.', data: schedule },
            { status: 201 }
        );
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Gagal menyimpan jadwal.';
        console.error('Error in /api/rl-schedule POST:', error);
        return NextResponse.json({ error: message }, { status: 400 });
    }
}

export async function DELETE(req: NextRequest) {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const { searchParams } = new URL(req.url);
        const returnItemId = searchParams.get('returnItemId');
        if (!returnItemId) {
            return NextResponse.json({ error: 'Parameter returnItemId wajib diisi.' }, { status: 400 });
        }

        await RlScheduleService.deleteSchedule(returnItemId);

        return NextResponse.json({ message: 'Jadwal berhasil dibatalkan.' });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Gagal membatalkan jadwal.';
        console.error('Error in /api/rl-schedule DELETE:', error);
        return NextResponse.json({ error: message }, { status: 400 });
    }
}
