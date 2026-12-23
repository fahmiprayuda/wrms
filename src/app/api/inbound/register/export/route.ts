import { NextRequest, NextResponse } from 'next/server';
import writeXlsxFile from 'write-excel-file/node';
import { auth } from '@/lib/auth';
import { buildInboundRegisterSheet, INBOUND_REGISTER_COLUMNS } from '@/lib/inbound-register-xlsx';
import { InboundRegisterService, parseRegisterRange, type RegisterRange } from '@/services/inbound-register-service';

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
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }

  try {
    const rows = await InboundRegisterService.getRegister(range);
    const buffer = await writeXlsxFile(buildInboundRegisterSheet(rows), {
      sheet: 'Register Inbound',
      columns: INBOUND_REGISTER_COLUMNS,
      stickyRowsCount: 1,
    }).toBuffer();

    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="register-inbound_${range.from}_${range.to}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error exporting inbound register:', error);
    return NextResponse.json({ error: 'Gagal membuat file export register inbound.' }, { status: 500 });
  }
}
