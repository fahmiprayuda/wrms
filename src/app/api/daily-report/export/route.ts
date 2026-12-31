import { NextRequest, NextResponse } from 'next/server';
import writeXlsxFile from 'write-excel-file/node';
import { errorResponse } from '@/lib/api-session';
import { auth } from '@/lib/auth';
import { REPORT_VIEW_LABELS, type ReportFilter } from '@/lib/daily-report';
import { buildReportSheet, REPORT_COLUMNS } from '@/lib/daily-report-xlsx';
import { DailyReportService, parseReportFilter } from '@/services/daily-report-service';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let filter: ReportFilter;
  try {
    filter = parseReportFilter(req.nextUrl.searchParams);
  } catch (error) {
    return errorResponse(error, 'Filter tidak valid.');
  }

  try {
    const { rows } = await DailyReportService.getReport(filter);
    const viewLabel = REPORT_VIEW_LABELS[filter.view];
    const buffer = await writeXlsxFile(buildReportSheet(filter.view, rows), {
      sheet: `Laporan ${viewLabel}`,
      columns: REPORT_COLUMNS,
      stickyRowsCount: 1,
    }).toBuffer();

    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="laporan-${viewLabel.toLowerCase()}_${filter.from}_${filter.to}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error exporting daily report:', error);
    return NextResponse.json({ error: 'Gagal membuat file export laporan.' }, { status: 500 });
  }
}
