import { NextResponse } from 'next/server';
import { errorResponse, requireUser } from '@/lib/api-session';
import { canSeePrintNotifications } from '@/lib/print-notification';
import { SuratJalanPrintService } from '@/services/surat-jalan-print-service';

/** Surat jalan Inbound → QC yang belum dicetak. */
export async function GET() {
  const session = await requireUser();
  if (session.response) return session.response;
  if (!canSeePrintNotifications(session.role)) {
    return NextResponse.json({ error: 'Notifikasi surat jalan hanya untuk Operator.' }, { status: 403 });
  }

  try {
    return NextResponse.json({ data: await SuratJalanPrintService.getPending(session.role) });
  } catch (error) {
    console.error('Error in /api/surat-jalan/prints GET:', error);
    return NextResponse.json({ error: 'Gagal mengambil daftar surat jalan.' }, { status: 500 });
  }
}

/** Mencatat cetak pertama, oleh siapa pun yang mencetak. */
export async function POST(req: Request) {
  const session = await requireUser();
  if (session.response) return session.response;

  try {
    return NextResponse.json({ data: await SuratJalanPrintService.recordPrint(await req.json(), session.userId) });
  } catch (error) {
    console.error('Error in /api/surat-jalan/prints POST:', error);
    return errorResponse(error, 'Gagal mencatat cetak surat jalan.');
  }
}
