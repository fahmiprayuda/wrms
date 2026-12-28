import { NextRequest, NextResponse } from 'next/server';
import writeXlsxFile from 'write-excel-file/node';
import { errorResponse } from '@/lib/api-session';
import { auth } from '@/lib/auth';
import { parseStayFilter, type StayFilter } from '@/lib/stock-control';
import { buildRecapSheet, RECAP_COLUMNS } from '@/lib/stock-control-xlsx';
import { todayInWib } from '@/lib/wib';
import { StockControlService } from '@/services/stock-control-service';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let filter: StayFilter;
  try {
    filter = parseStayFilter(req.nextUrl.searchParams);
  } catch (error) {
    return errorResponse(error, 'Filter tidak valid.');
  }

  try {
    const buffer = await writeXlsxFile(buildRecapSheet(await StockControlService.getRows(filter)), {
      sheet: 'Rekap SC',
      columns: RECAP_COLUMNS,
      stickyRowsCount: 1,
    }).toBuffer();

    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="rekap-sc_${filter.view.toLowerCase()}_${todayInWib()}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error exporting stock control recap:', error);
    return NextResponse.json({ error: 'Gagal membuat file export rekap SC.' }, { status: 500 });
  }
}
