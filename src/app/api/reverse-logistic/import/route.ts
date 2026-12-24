import { NextRequest, NextResponse } from 'next/server';
import readXlsxFile from 'read-excel-file/node';
import { errorResponse, requireUser } from '@/lib/api-session';
import { canManageInstruction } from '@/lib/rl-instruction';
import { parseImportRows } from '@/lib/rl-instruction-xlsx';
import { RlInstructionService } from '@/services/rl-instruction-service';

const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Hanya preview: membaca file dan memvalidasi, tidak menulis ke database. */
export async function POST(req: NextRequest) {
  const user = await requireUser();
  if ('response' in user) return user.response;
  if (!canManageInstruction(user.role)) {
    return NextResponse.json({ error: 'Hanya tim Reverse Logistic yang dapat mengunggah instruksi.' }, { status: 403 });
  }

  try {
    const file = (await req.formData()).get('file');
    if (!(file instanceof File)) throw new Error('File belum dipilih.');
    if (file.size > MAX_FILE_BYTES) throw new Error('Ukuran file maksimal 2 MB.');

    const [firstSheet] = await readXlsxFile(Buffer.from(await file.arrayBuffer()));
    const data = (firstSheet && 'data' in firstSheet ? firstSheet.data : []) as unknown[][];
    return NextResponse.json({ data: await RlInstructionService.previewImport(parseImportRows(data)) });
  } catch (error) {
    console.error('Error importing RL instructions:', error);
    return errorResponse(error, 'File tidak bisa dibaca. Pastikan formatnya .xlsx.');
  }
}
