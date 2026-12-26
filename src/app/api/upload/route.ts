import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import { QC_PHOTO_DIR, newQcPhotoName } from '@/lib/qc-photo';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file');

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'File foto wajib dilampirkan.' }, { status: 400 });
    }

    const filename = newQcPhotoName(file.type);
    if (!filename) {
      return NextResponse.json(
        { error: 'Format file tidak didukung. Gunakan JPG, PNG, atau WebP.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: 'Ukuran foto maksimal 5 MB per file.' },
        { status: 400 }
      );
    }

    await mkdir(QC_PHOTO_DIR, { recursive: true });
    const bytes = await file.arrayBuffer();
    await writeFile(path.join(QC_PHOTO_DIR, filename), Buffer.from(bytes));

    return NextResponse.json({ url: `/uploads/qc/${filename}` }, { status: 201 });
  } catch (error) {
    console.error('Error uploading QC photo:', error);
    return NextResponse.json({ error: 'Gagal mengunggah foto QC.' }, { status: 500 });
  }
}
