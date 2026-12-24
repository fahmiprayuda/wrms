import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { WarehouseHandoverService } from '@/services/warehouse-handover-service';

export async function POST(req: NextRequest) {
    const user = await requireUser();
    if (user.response) return user.response;

    try {
        const data = await WarehouseHandoverService.completeChecklist(await req.json(), user.userId);
        const held = data.discrepancyCount > 0 ? ` ${data.discrepancyCount} RMA masuk Discrepancy.` : '';
        return NextResponse.json({
            message: `${data.manifestNumber}: ${data.matchedCount} RMA diterima, menunggu putaway.${held}`,
            data,
        });
    } catch (error) {
        console.error('Error in /api/warehouse-handover/checklist POST:', error);
        return errorResponse(error, 'Gagal menyelesaikan checklist.');
    }
}
