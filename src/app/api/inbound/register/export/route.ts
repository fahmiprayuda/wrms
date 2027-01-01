import { NextRequest, NextResponse } from 'next/server';
import writeXlsxFile from 'write-excel-file/node';
import { errorResponse } from '@/lib/api-session';
import { auth } from '@/lib/auth';
import { buildInboundRegisterSheet, INBOUND_REGISTER_COLUMNS } from '@/lib/inbound-register-xlsx';
import {
  InboundRegisterService,
  parseInboundRegisterFilter,
  type InboundRegisterFilter,
} from '@/services/inbound-register-service';
import { todayInWib } from '@/lib/wib';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let filter: InboundRegisterFilter;
  try {
    filter = parseInboundRegisterFilter(req.nextUrl.searchParams);
  } catch (error) {
    return errorResponse(error, 'Filter tidak valid.');
  }

  try {
    const { rows } = await InboundRegisterService.getRegister(filter);
    const name =
      filter.view === 'RANGE'
        ? [filter.range.from, filter.range.to, filter.status?.toLowerCase()].filter(Boolean).join('_')
        : `${filter.view === 'PENDING' ? 'pending' : 'pencarian'}_${todayInWib()}`;
    const buffer = await writeXlsxFile(buildInboundRegisterSheet(rows), {
      sheet: 'Register Inbound',
      columns: INBOUND_REGISTER_COLUMNS,
      stickyRowsCount: 1,
    }).toBuffer();

    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="register-inbound_${name}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error exporting inbound register:', error);
    return NextResponse.json({ error: 'Gagal membuat file export register inbound.' }, { status: 500 });
  }
}
