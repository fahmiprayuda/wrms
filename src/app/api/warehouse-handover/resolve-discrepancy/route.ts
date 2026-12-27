import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireAction } from '@/lib/api-session';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';

export async function POST(req: NextRequest) {
    const user = await requireAction('SC_CHECKLIST');
    if (user.response) return user.response;

    try {
        const data = await WarehouseHandoverService.resolveScDiscrepancy(await req.json(), user.userId);
        return NextResponse.json({ message: `Selisih RMA ${data.rmaNumber} selesai, barang menunggu putaway.`, data });
    } catch (error) {
        console.error('Error in /api/warehouse-handover/resolve-discrepancy POST:', error);
        return errorResponse(error, 'Gagal menyelesaikan selisih.');
    }
}
