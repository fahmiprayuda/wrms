import { errorMessage } from '@/lib/error-message';
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';

export async function GET() {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const data = await WarehouseHandoverService.getScDiscrepancies();
        return NextResponse.json({ data });
    } catch (error) {
        console.error('Error in /api/warehouse-handover/discrepancies GET:', error);
        return NextResponse.json(
            { error: errorMessage(error, 'Gagal mengambil daftar discrepancy.') },
            { status: 500 }
        );
    }
}
