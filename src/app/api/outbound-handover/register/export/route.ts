import { NextRequest, NextResponse } from 'next/server';
import writeXlsxFile from 'write-excel-file/node';
import { errorResponse } from '@/lib/api-session';
import { auth } from '@/lib/auth';
import { buildOutboundRegisterSheet, OUTBOUND_REGISTER_COLUMNS } from '@/lib/outbound-register-xlsx';
import { parseRegisterRange, type RegisterRange } from '@/services/inbound-register-service';
import { OutboundRegisterService } from '@/services/outbound-register-service';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  let range: RegisterRange;
  try {
    range = parseRegisterRange(searchParams.get('from'), searchParams.get('to'));
  } catch (error) {
    return errorResponse(error, 'Filter tidak valid.');
  }

  try {
    const rows = await OutboundRegisterService.getRegister(range);
    const buffer = await writeXlsxFile(buildOutboundRegisterSheet(rows), {
      sheet: 'Register Outbound',
      columns: OUTBOUND_REGISTER_COLUMNS,
      stickyRowsCount: 1,
    }).toBuffer();

    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="register-outbound_${range.from}_${range.to}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error exporting outbound register:', error);
    return NextResponse.json({ error: 'Gagal membuat file export register outbound.' }, { status: 500 });
  }
}
