import { NextRequest, NextResponse } from 'next/server';
import { errorResponse, requireAction } from '@/lib/api-session';
import { InboundService, handoverToQcSchema } from '@/services/inbound-service';

export async function POST(req: NextRequest) {
  const user = await requireAction('HANDOVER_TO_QC');
  if ('response' in user) return user.response;

  try {
    const parsed = handoverToQcSchema.parse(await req.json());
    const result = await InboundService.handoverToQc(
      parsed.orderIds,
      user.userId,
      parsed.receivedByQcId,
      parsed.shipmentIds
    );

    return NextResponse.json({
      message: `${result.updatedOrders.length} paket diserahkan ke ${result.qcManifest?.receivedByQcName}. Surat jalan bisa dicetak setelah QC selesai menerima.`,
      data: result.updatedOrders,
      manifest: result.qcManifest,
    });
  } catch (error: unknown) {
    console.error('Error in /api/inbound/handover-qc:', error);
    return errorResponse(error, 'Gagal handover paket ke tim QC.');
  }
}
