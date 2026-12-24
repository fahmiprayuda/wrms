import { NextRequest, NextResponse } from 'next/server';
import readXlsxFile from 'read-excel-file/node';
import { errorResponse, requireUser } from '@/lib/api-session';
import { MAX_MASTER_IMPORT_BYTES, parseCsv } from '@/lib/master-data-import';
import { MasterDataService } from '@/services/master-data-service';

/** CSV dari Excel lama bisa memakai Windows-1252, bukan UTF-8. */
function decodeText(buffer: ArrayBuffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

async function readRows(file: File): Promise<unknown[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv')) return parseCsv(decodeText(await file.arrayBuffer()));
  if (!name.endsWith('.xlsx')) throw new Error('File harus .csv atau .xlsx.');
  const [firstSheet] = await readXlsxFile(Buffer.from(await file.arrayBuffer()));
  return (firstSheet && 'data' in firstSheet ? firstSheet.data : []) as unknown[][];
}

/** `commit=true` menyimpan; selain itu hanya preview. File divalidasi ulang di kedua mode. */
export async function POST(req: NextRequest) {
  const user = await requireUser();
  if ('response' in user) return user.response;
  if (user.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Hanya Super Admin yang dapat mengimport Master Data.' }, { status: 403 });
  }

  try {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new Error('File belum dipilih.');
    if (file.size > MAX_MASTER_IMPORT_BYTES) throw new Error('Ukuran file maksimal 2 MB.');

    const result = await MasterDataService.importRows(await readRows(file), {
      commit: form.get('commit') === 'true',
      fileName: file.name.slice(0, 200),
      userId: user.userId,
    });
    return NextResponse.json({ data: result });
  } catch (error) {
    console.error('Error importing master data:', error);
    return errorResponse(error, 'File tidak bisa dibaca. Pastikan formatnya .csv atau .xlsx.');
  }
}
